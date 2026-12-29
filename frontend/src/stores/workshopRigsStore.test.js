import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { createExtensionsApi } from "./extensionsApi.js";
import { createExtensionsStore } from "./createExtensionsStore.js";
import { createWorkshopRigsStore } from "./createWorkshopRigsStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const MANIFEST_A = JSON.stringify(
  {
    id: "acme/alpha",
    name: "Alpha Rig",
    version: "1.0.0",
    permissions: ["hooks:read", "traffic:read"],
    min_api_level: 1,
    clients: {
      "marasi-app": {
        ui: "assets/web/index.html",
        sdk: 1,
        styles: true,
        background: false,
        rail: { label: "Alpha", icon: "wrench" },
      },
    },
  },
  null,
  2,
);

const MANIFEST_UNTRUSTED = JSON.stringify(
  {
    id: "foreign/untrusted",
    name: "Foreign Rig",
    version: "0.2.0",
    permissions: ["hooks:write", "network"],
    min_api_level: 1,
    clients: {
      "marasi-app": {
        ui: "assets/web/index.html",
        sdk: 1,
      },
    },
  },
  null,
  2,
);

const BINARY_PNG = {
  encoding: "base64",
  mime_type: "image/png",
  size_bytes: 4,
  content: "iVBORw==",
};

function setup(initialRigs) {
  const marasi = {
    path: "/p/test.marasi",
    token: "proj.1",
    rigs: initialRigs ?? [
      {
        id: "rig-a",
        name: "Alpha Rig",
        package_id: "acme/alpha",
        version: "1.0.0",
        status: "enabled",
        enabled: true,
        digest: "d".repeat(64),
        rig_token: "tok-a-1",
        permissions: ["hooks:read", "traffic:read"],
        development: true,
        files: {
          "manifest.json": MANIFEST_A,
          "index.json": '{"hooks":["request"],"routes":{}}',
          "hooks.lua": "return { request = function(req) end }\n",
          "assets/web/index.html": "<!doctype html><html><body><h1>Alpha</h1></body></html>\n",
          "assets/icon.png": BINARY_PNG,
        },
      },
      {
        id: "rig-u",
        name: "Foreign Rig",
        package_id: "foreign/untrusted",
        version: "0.2.0",
        status: "untrusted",
        enabled: false,
        digest: "u".repeat(64),
        rig_token: "",
        permissions: ["hooks:write", "network"],
        development: false,
        files: {
          "manifest.json": MANIFEST_UNTRUSTED,
          "index.json": '{"hooks":["request"],"routes":{}}',
          "hooks.lua": "return { request = function(req) end }\n",
          "assets/web/index.html": "<!doctype html><html><body><h1>Foreign</h1></body></html>\n",
        },
      },
    ],
    postCalls: [],
    archiveBytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
  };

  const find = (id) => marasi.rigs.find((r) => r.id === id);
  const summaryOf = (r) => ({
    id: r.id,
    name: r.name,
    package_id: r.package_id,
    version: r.version,
    status: r.status,
    enabled: r.enabled,
    digest: r.digest,
    rig_token: r.rig_token || undefined,
    permissions: r.permissions,
    development: r.development,
    updated_at: "2026-12-29T10:00:00Z",
  });

  const routes = {
    "GET /service/status": () => ({ project: marasi.path, project_token: marasi.token }),
    "GET /rigs": () => ({ items: marasi.rigs.map(summaryOf) }),
    "POST /rigs": (query, body, headers) => {
      marasi.postCalls.push({ query, body, headers });
      const manifest = JSON.parse(body.files["manifest.json"]);
      const existing = marasi.rigs.find((r) => r.package_id === manifest.id);
      if (existing && headers["X-Marasi-Rig-Token"] !== undefined && headers["X-Marasi-Rig-Token"] !== existing.rig_token) {
        return { status: 409, body: { error: "rig_changed", message: "rig changed" } };
      }
      if (existing) {
        existing.name = manifest.name;
        existing.version = manifest.version;
        existing.permissions = manifest.permissions ?? [];
        existing.digest = `${existing.digest.slice(0, 62)}${String(marasi.postCalls.length).padStart(2, "0")}`;
        if (body.await_approval) {
          existing.status = "untrusted";
          existing.enabled = false;
          existing.rig_token = "";
        } else if (body.approve) {
          existing.status = "enabled";
          existing.enabled = true;
          existing.development = true;
          existing.rig_token = `tok-${existing.id}-${marasi.postCalls.length}`;
        }
        existing.files = {
          ...body.files,
          "index.json": JSON.stringify({ generated: marasi.postCalls.length }),
        };
        return { ...summaryOf(existing), manifest, index: { hooks: [], routes: {} }, settings: {} };
      }
      const created = {
        id: `rig-new-${marasi.postCalls.length}`,
        name: manifest.name,
        package_id: manifest.id,
        version: manifest.version,
        status: body.approve ? "enabled" : "untrusted",
        enabled: Boolean(body.approve),
        digest: `n${String(marasi.postCalls.length).padStart(63, "0")}`,
        rig_token: body.approve ? `tok-new-${marasi.postCalls.length}` : "",
        permissions: manifest.permissions ?? [],
        development: Boolean(body.approve),
        files: {
          ...body.files,
          "index.json": '{"hooks":["request"],"routes":{}}',
        },
      };
      marasi.rigs.push(created);
      return { ...summaryOf(created), manifest, index: { hooks: [], routes: {} }, settings: {} };
    },
  };

  for (const id of ["rig-a", "rig-u", "rig-err", "rig-new-1", "rig-new-2"]) {
    routes[`GET /rigs/${id}`] = () => {
      const r = find(id);
      if (!r) return { status: 404, body: { error: "not_found", message: "not found" } };
      return { ...summaryOf(r), manifest: JSON.parse(r.files["manifest.json"]), index: { hooks: [], routes: {} }, settings: {} };
    };
    routes[`GET /rigs/${id}/files`] = () => {
      const r = find(id);
      if (!r) return { status: 404, body: { error: "not_found", message: "not found" } };
      return {
        id: r.id,
        package_id: r.package_id,
        status: r.status,
        digest: r.digest,
        rig_token: r.rig_token || undefined,
        files: r.files,
        readonly_files: ["index.json"],
      };
    };
    routes[`GET /rigs/${id}/archive`] = () => marasi.archiveBytes;
    routes[`GET /rigs/${id}/logs`] = () => ({ items: [] });
    routes[`GET /documents/rig/${id}`] = () => ({ items: [], next_cursor: null });
  }

  const client = fakeServiceClient(routes);
  const api = createExtensionsApi(client);
  const extensions = createExtensionsStore(api);
  const approvedHtml = [];
  const interfaceApprovals = {
    async approve(entry, html) {
      approvedHtml.push({ entry, html });
    },
    cover() {},
  };
  const interfacesAllowed = writable(true);
  const savedFiles = [];
  const saveFileAs = async (...args) => {
    savedFiles.push(args);
    return "/Users/test/Downloads/" + args[1];
  };

  const rigsStore = createWorkshopRigsStore({
    extensions,
    interfaceApprovals,
    interfacesAllowed,
    saveFileAs,
  });

  return {
    marasi,
    extensions,
    rigsStore,
    approvedHtml,
    interfacesAllowed,
    savedFiles,
    view: () => get(rigsStore),
  };
}

test("loads files across enabled and untrusted rigs and tracks dirty buffers per rig in memory", async () => {
  const { extensions, rigsStore, view } = setup();
  await extensions.load();

  await rigsStore.selectRig("rig-a");
  assert.equal(view().session.selectedFile, "hooks.lua");
  assert.equal(view().isDirty, false);
  assert.equal(view().dirtyCount, 0);

  // Edit rig-a -> dirty count becomes 1
  rigsStore.editFile("rig-a", "hooks.lua", "return { request = function(req) req:url() end }\n");
  assert.equal(view().isDirty, true);
  assert.equal(view().dirtyCount, 1);
  assert.deepEqual(view().dirtyRigIds, ["rig-a"]);

  // Switch to untrusted rig-u, load its files, edit it -> dirty count becomes 2
  await rigsStore.selectRig("rig-u");
  assert.equal(view().session.status, "untrusted");
  rigsStore.editFile("rig-u", "hooks.lua", "-- edited untrusted\nreturn {}\n");
  assert.equal(view().dirtyCount, 2);

  // Switching back to rig-a keeps its in-memory dirty edits intact
  await rigsStore.selectRig("rig-a");
  assert.match(view().session.files["hooks.lua"], /req:url\(\)/);
  assert.equal(view().dirtyCount, 2);

  // Reverting rig-a back to base drops dirty count to 1
  rigsStore.revertRig("rig-a");
  assert.equal(view().isDirty, false);
  assert.equal(view().dirtyCount, 1);
});

test("approved rig save sends replace=true & approve=true, preserves binary assets, omits index.json, and updates local HTML approval", async () => {
  const { marasi, extensions, rigsStore, approvedHtml, view } = setup();
  await extensions.load();
  await rigsStore.selectRig("rig-a");

  const nextHtml = "<!doctype html><html><body><h1>Updated Alpha</h1></body></html>\n";
  rigsStore.editFile("rig-a", "assets/web/index.html", nextHtml);
  rigsStore.createFile("rig-a", "lib/helper.lua", "return { ok = true }\n");

  const res = await rigsStore.saveRig("rig-a");
  assert.equal(res.saved, true);
  assert.equal(view().isDirty, false);
  assert.equal(view().dirtyCount, 0);

  const sent = marasi.postCalls[0];
  assert.equal(sent.headers["X-Marasi-Rig-Token"], "tok-a-1");
  assert.equal(sent.body.replace, true);
  assert.equal(sent.body.approve, true);
  assert.equal(sent.body.await_approval, undefined);
  assert.equal(sent.body.development, undefined);
  assert.equal(sent.body.files["index.json"], undefined);
  assert.deepEqual(sent.body.files["assets/icon.png"], BINARY_PNG);
  assert.equal(sent.body.files["lib/helper.lua"], "return { ok = true }\n");

  // Local device HTML approval updated automatically for Live Preview
  assert.equal(approvedHtml.length, 1);
  assert.equal(approvedHtml[0].entry.packageId, "acme/alpha");
  assert.equal(approvedHtml[0].html, nextHtml);
});

test("untrusted rig save sends replace=true & await_approval=true and NEVER approves Lua or HTML", async () => {
  const { marasi, extensions, rigsStore, approvedHtml, view } = setup();
  await extensions.load();
  await rigsStore.selectRig("rig-u");

  rigsStore.editFile("rig-u", "hooks.lua", "-- reviewed comment\nreturn {}\n");
  const res = await rigsStore.saveRig("rig-u");
  assert.equal(res.saved, true);
  assert.equal(view().isDirty, false);
  assert.equal(view().session.status, "untrusted");

  const sent = marasi.postCalls[0];
  assert.equal(sent.body.replace, true);
  assert.equal(sent.body.await_approval, true);
  assert.equal(sent.body.approve, undefined);
  assert.equal(approvedHtml.length, 0);
});

test("409 rig_changed conflict preserves dirty buffer and supports Reload from project and Overwrite with my edits", async () => {
  const { marasi, extensions, rigsStore, view } = setup();
  await extensions.load();
  await rigsStore.selectRig("rig-a");

  rigsStore.editFile("rig-a", "hooks.lua", "-- local edit\nreturn {}\n");

  // Another client modifies rig-a on the server
  marasi.rigs[0].rig_token = "tok-a-external";
  marasi.rigs[0].digest = "e".repeat(64);
  marasi.rigs[0].files["hooks.lua"] = "-- server edit\nreturn {}\n";

  // Save hits 409 rig_changed because we send our base token tok-a-1
  const firstTry = await rigsStore.saveRig("rig-a");
  assert.equal(firstTry.saved, false);
  assert.equal(firstTry.conflict, true);
  assert.equal(view().session.conflict, true);
  assert.equal(view().session.files["hooks.lua"], "-- local edit\nreturn {}\n");

  // Overwrite with my edits fetches the latest token and succeeds
  const overwriteRes = await rigsStore.saveRig("rig-a", { overwrite: true });
  assert.equal(overwriteRes.saved, true);
  assert.equal(view().session.conflict, false);
  assert.equal(view().isDirty, false);
  assert.equal(marasi.postCalls[1].headers["X-Marasi-Rig-Token"], "tok-a-external");
  assert.equal(marasi.rigs[0].files["hooks.lua"], "-- local edit\nreturn {}\n");

  // Now test Reload from project after another external change
  rigsStore.editFile("rig-a", "hooks.lua", "-- another local edit\nreturn {}\n");
  marasi.rigs[0].digest = "f".repeat(64);
  marasi.rigs[0].files["hooks.lua"] = "-- reloaded from project\nreturn {}\n";
  await rigsStore.onRigChanged({ id: "rig-a", digest: "f".repeat(64), rig_token: "tok-a-99", status: "enabled" });
  assert.equal(view().session.conflict, true);
  assert.equal(view().session.files["hooks.lua"], "-- another local edit\nreturn {}\n");

  await rigsStore.reloadRig("rig-a");
  assert.equal(view().session.conflict, false);
  assert.equal(view().isDirty, false);
  assert.equal(view().session.files["hooks.lua"], "-- reloaded from project\nreturn {}\n");
});

test("external rig.updated auto-refreshes a clean rig silently", async () => {
  const { marasi, extensions, rigsStore, view } = setup();
  await extensions.load();
  await rigsStore.selectRig("rig-a");

  marasi.rigs[0].digest = "c".repeat(64);
  marasi.rigs[0].files["hooks.lua"] = "-- refreshed automatically\nreturn {}\n";
  await rigsStore.onRigChanged({ id: "rig-a", digest: "c".repeat(64), rig_token: "tok-a-2", status: "enabled" });

  assert.equal(view().session.conflict, false);
  assert.equal(view().session.files["hooks.lua"], "-- refreshed automatically\nreturn {}\n");
});

test("file CRUD protects manifest.json and index.json, handles binary upload, and switches files cleanly for mobile file bar", async () => {
  const { extensions, rigsStore, view } = setup();
  await extensions.load();
  await rigsStore.selectRig("rig-a");

  // Cannot delete or rename manifest.json or index.json
  assert.equal(rigsStore.deleteFile("rig-a", "manifest.json").ok, false);
  assert.equal(rigsStore.renameFile("rig-a", "manifest.json", "lib/m.lua").ok, false);
  assert.equal(rigsStore.deleteFile("rig-a", "index.json").ok, false);
  assert.equal(rigsStore.editFile("rig-a", "index.json", "{}"), false);

  // Create, rename, and delete a Lua module
  assert.equal(rigsStore.createFile("rig-a", "lib/a.lua", "return 1\n").ok, true);
  assert.equal(view().session.selectedFile, "lib/a.lua");
  assert.equal(rigsStore.renameFile("rig-a", "lib/a.lua", "lib/b.lua").ok, true);
  assert.equal(view().session.selectedFile, "lib/b.lua");
  assert.equal(view().session.files["lib/a.lua"], undefined);

  // Upload a binary asset under assets/
  assert.equal(
    rigsStore.uploadBinaryAsset("rig-a", "assets/badge.png", {
      mimeType: "image/png",
      sizeBytes: 3,
      base64: "AQID",
    }).ok,
    true,
  );
  assert.equal(view().activeFileIsBinary, true);

  // Mobile file-bar index switching
  const ordered = view().orderedPaths;
  rigsStore.selectFileByIndex("rig-a", 0);
  assert.equal(view().session.selectedFile, ordered[0]);
  rigsStore.selectFileByIndex("rig-a", 1);
  assert.equal(view().session.selectedFile, ordered[1]);

  assert.equal(rigsStore.deleteFile("rig-a", "lib/b.lua").ok, true);
  assert.equal(view().session.files["lib/b.lua"], undefined);
});

test("createRig installs a new template immediately as approved and approves its interface HTML", async () => {
  const { marasi, extensions, rigsStore, approvedHtml, view } = setup();
  await extensions.load();

  const created = await rigsStore.createRig({
    template: "full-interface",
    name: "Fresh Rig",
    packageId: "local/fresh-rig",
    description: "Built in Workshop",
  });

  assert.equal(created.packageId, "local/fresh-rig");
  assert.equal(marasi.postCalls[0].body.approve, true);
  assert.equal(marasi.postCalls[0].body.development, undefined);
  assert.equal(approvedHtml.length, 1);
  assert.equal(approvedHtml[0].entry.packageId, "local/fresh-rig");
  assert.equal(view().selectedRig.id, created.id);
  assert.equal(view().session.selectedFile, "hooks.lua");
});

test("exportRig fetches archive bytes and saves .marasi-rig via saveFileAs", async () => {
  const { extensions, rigsStore, savedFiles } = setup();
  await extensions.load();
  await rigsStore.selectRig("rig-a");

  const path = await rigsStore.exportRig("rig-a");
  assert.equal(path, "/Users/test/Downloads/acme-alpha.marasi-rig");
  assert.equal(savedFiles.length, 1);
  assert.equal(savedFiles[0][1], "acme-alpha.marasi-rig");
  assert.equal(savedFiles[0][3], "*.marasi-rig");
  assert.equal(savedFiles[0][4], "UEsDBA==");
});

test("minified HTML defaults to locked until unlocked per session, and clear() resets dirtyCount", async () => {
  const { marasi, extensions, rigsStore, view } = setup();
  const bundledHtml = `<!doctype html><html><head><script type="module" crossorigin>${"var a=1;".repeat(120)}</script></head><body></body></html>`;
  marasi.rigs[0].files["assets/web/index.html"] = bundledHtml;

  await extensions.load();
  await rigsStore.selectRig("rig-a", { file: "assets/web/index.html" });
  assert.equal(view().activeFileMinified, true);
  assert.equal(view().activeFileMinifiedLocked, true);

  rigsStore.unlockMinified("rig-a", "assets/web/index.html");
  assert.equal(view().activeFileMinifiedLocked, false);

  rigsStore.editFile("rig-a", "hooks.lua", "-- dirty\nreturn {}\n");
  assert.equal(view().dirtyCount, 1);

  rigsStore.clear();
  assert.equal(view().dirtyCount, 0);
  assert.deepEqual(view().dirtyRigIds, []);
});

test("selectedRig exposes hydrated manifest, index, and logs from extensionsStore.selected while watching", async () => {
  const { extensions, rigsStore, view } = setup();
  const stopWatch = extensions.watch();
  try {
    await extensions.load();
    await rigsStore.selectRig("rig-a");
    assert.equal(view().selectedRig.id, "rig-a");
    assert.equal(view().selectedRig.manifest?.id, "acme/alpha");
    assert.ok(view().selectedRig.index);
    assert.ok(Array.isArray(view().selectedRig.logs));
  } finally {
    stopWatch();
  }
});

test("error-status rig from a shared project saves with await_approval=true and never auto-approves HTML", async () => {
  const brokenManifest = JSON.stringify({
    id: "foreign/broken",
    name: "Broken Foreign Rig",
    version: "0.1.0",
    permissions: ["hooks:write"],
    min_api_level: 1,
    clients: { "marasi-app": { ui: "assets/web/index.html", sdk: 1 } },
  });
  const { marasi, extensions, rigsStore, approvedHtml, view } = setup([
    {
      id: "rig-err",
      name: "Broken Foreign Rig",
      package_id: "foreign/broken",
      version: "0.1.0",
      status: "error",
      enabled: false,
      digest: "e".repeat(64),
      rig_token: "",
      permissions: ["hooks:write"],
      development: false,
      files: {
        "manifest.json": brokenManifest,
        "index.json": "{}",
        "hooks.lua": "syntax error !!!",
        "assets/web/index.html": "<html><body>Broken</body></html>",
      },
    },
  ]);

  await extensions.load();
  await rigsStore.selectRig("rig-err");
  rigsStore.editFile("rig-err", "hooks.lua", "return { request = function(req) end }\n");

  const res = await rigsStore.saveRig("rig-err");
  assert.equal(res.saved, true);
  assert.equal(res.untrusted, true);
  assert.equal(marasi.postCalls[0].body.await_approval, true);
  assert.equal(marasi.postCalls[0].body.approve, undefined);
  assert.equal(approvedHtml.length, 0);
  assert.equal(view().session.status, "untrusted");
});

test("concurrent edits, new files, and deletions made while saveRig is in flight are preserved as dirty edits", async () => {
  let releasePost;
  const postGate = new Promise((resolve) => (releasePost = resolve));
  const { marasi, extensions, rigsStore, view } = setup();
  const origSaveFiles = extensions.saveFiles.bind(extensions);
  extensions.saveFiles = async (files, opts) => {
    await postGate;
    return origSaveFiles(files, opts);
  };

  await extensions.load();
  await rigsStore.selectRig("rig-a");

  rigsStore.editFile("rig-a", "hooks.lua", "-- v1\nreturn {}\n");
  const savePromise = rigsStore.saveRig("rig-a");

  // While saveRig is in flight, user types v2 into hooks.lua and creates lib/live.lua.
  await Promise.resolve();
  rigsStore.editFile("rig-a", "hooks.lua", "-- v2 typed during save\nreturn {}\n");
  rigsStore.createFile("rig-a", "lib/live.lua", "return { live = true }\n");

  releasePost();
  const res = await savePromise;
  assert.equal(res.saved, true);
  assert.equal(marasi.rigs[0].files["hooks.lua"], "-- v1\nreturn {}\n");
  // Server baseFiles holds v1, while working files keep v2 + lib/live.lua as dirty edits!
  assert.equal(view().session.baseFiles["hooks.lua"], "-- v1\nreturn {}\n");
  assert.equal(view().session.files["hooks.lua"], "-- v2 typed during save\nreturn {}\n");
  assert.equal(view().session.files["lib/live.lua"], "return { live = true }\n");
  assert.equal(view().isDirty, true);
  assert.deepEqual([...view().dirtyPaths].sort(), ["hooks.lua", "lib/live.lua"]);
});

test("saveRig refuses in-place manifest.json package ID changes locally without calling POST /rigs", async () => {
  const { marasi, extensions, rigsStore, view } = setup();
  await extensions.load();
  await rigsStore.selectRig("rig-a");

  const mutatedManifest = JSON.stringify({ ...JSON.parse(MANIFEST_A), id: "acme/renamed-id" }, null, 2);
  rigsStore.editFile("rig-a", "manifest.json", mutatedManifest);

  const res = await rigsStore.saveRig("rig-a");
  assert.equal(res.saved, false);
  assert.equal(res.error, "Package ID cannot be changed in place");
  assert.equal(view().session.saveError, "Package ID cannot be changed in place");
  assert.equal(marasi.postCalls.length, 0);
});

test("resync refreshes clean rig sessions, flags dirty changed sessions, and handles removed rigs", async () => {
  const { marasi, extensions, rigsStore, view } = setup();
  await extensions.load();
  await rigsStore.selectRig("rig-a");
  await rigsStore.selectRig("rig-u");

  // Keep rig-a clean, make rig-u dirty.
  rigsStore.editFile("rig-u", "hooks.lua", "-- dirty local edit\nreturn {}\n");

  // Server updates both rigs while offline/reset.
  marasi.rigs[0].digest = "9".repeat(64);
  marasi.rigs[0].rig_token = "tok-a-resync";
  marasi.rigs[0].files["hooks.lua"] = "-- server resynced clean rig\nreturn {}\n";

  marasi.rigs[1].digest = "8".repeat(64);
  marasi.rigs[1].files["hooks.lua"] = "-- server changed dirty rig\nreturn {}\n";

  await rigsStore.resync();

  // Clean rig-a is updated in place with server files.
  assert.equal(view().sessions["rig-a"].files["hooks.lua"], "-- server resynced clean rig\nreturn {}\n");
  assert.equal(view().sessions["rig-a"].baseDigest, "9".repeat(64));
  assert.equal(view().sessions["rig-a"].conflict, false);

  // Dirty rig-u keeps local edits and surfaces conflict / externalChange.
  assert.equal(view().sessions["rig-u"].files["hooks.lua"], "-- dirty local edit\nreturn {}\n");
  assert.equal(view().sessions["rig-u"].externalChange, true);
  assert.equal(view().sessions["rig-u"].conflict, true);

  // If clean rig-a is removed on the server, resync drops its session cleanly.
  marasi.rigs = marasi.rigs.filter((r) => r.id !== "rig-a");
  await rigsStore.resync();
  assert.equal(view().sessions["rig-a"], undefined);
});

test("createRig bails cleanly when clear() runs across awaits", async () => {
  let releasePost;
  const postGate = new Promise((resolve) => (releasePost = resolve));
  const { extensions, rigsStore, view } = setup();
  const origSaveFiles = extensions.saveFiles.bind(extensions);
  extensions.saveFiles = async (files, opts) => {
    await postGate;
    return origSaveFiles(files, opts);
  };

  await extensions.load();
  const creating = rigsStore.createRig({
    template: "minimal-lua",
    name: "Interrupted Rig",
    packageId: "local/interrupted",
  });
  rigsStore.clear();
  releasePost();
  const result = await creating;
  assert.equal(result, null);
  assert.equal(view().selectedRigId, null);
  assert.deepEqual(view().sessions, {});
});
