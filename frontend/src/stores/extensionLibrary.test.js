// The Extension library and what is added from it, over a fake Marasi that
// keeps the rules of the real one: a digest approved before starts at once
// unless it brings saved data or the install asks to wait, saved data comes
// back only with an install, and never together with replace.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { addFileToLibrary } from "../lib/extensions/toLibrary.js";
import { addToProject, installFile, replaceFromLibrary, reviewExtension } from "../lib/extensions/approval.js";
import { createApprovalPrompt } from "../lib/extensions/approvalPrompt.js";
import { currentSettings } from "../lib/extensions/savedData.js";
import { createExtensionsApi } from "./extensionsApi.js";
import { createExtensionLibrary } from "./createExtensionLibrary.js";
import { createExtensionsStore } from "./createExtensionsStore.js";
import { unreachable } from "../lib/service/errors.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const PKG = "acme/notes";
const settings = [
  { key: "colour", label: "Colour", type: "number", default: 3, min: 1, max: 8 },
  { key: "header", label: "Header", type: "text", default: "Authorization" },
];
const pack = (version, fields = {}) => ({
  package_id: PKG,
  version,
  digest: `sha256:${version}`,
  auto_include: false,
  manifest: { id: PKG, name: "Notes", version, author: "Acme", description: "Keeps notes.", permissions: ["traffic:read"], settings, secrets: [{ key: "API_KEY", label: "API key" }] },
  ...fields,
});
const installation = (id, fields = {}) => ({ id, name: "Notes", package_id: PKG, version: "1", digest: "sha256:1", status: "enabled", enabled: true, updated_at: "2026-12-28T10:00:00Z", ...fields });
const removed = (id, fields = {}) => installation(id, { status: "removed", enabled: false, digest: "", ...fields });
const refusal = (status, error) => ({ status, body: { error, message: error } });

// A package file, which the fake Marasi reads as pack("1").
const FILE = new Uint8Array([80, 75, 3, 4]);

function setup({ library = [pack("1")], extensions = [], trusted = [], documents = {}, librarySettings = {} } = {}) {
  const marasi = {
    path: "/p/one.marasi",
    library,
    extensions,
    trusted,
    documents,
    librarySettings: Object.fromEntries(
      Object.entries(librarySettings).map(([pkgId, state]) => [
        pkgId,
        { overrides: { ...(state.overrides ?? {}) }, rev: state.rev ?? (Object.keys(state.overrides ?? {}).length ? 1 : 0) },
      ]),
    ),
    installs: [],
    uploads: 0,
    approvals: [],
    ran: [],
    secrets: {},
  };
  const find = (id) => marasi.extensions.find((e) => e.id === id);
  const put = (extension) => {
    marasi.extensions = [...marasi.extensions.filter((e) => e.id !== extension.id), extension];
    if (extension.status === "enabled") marasi.ran.push(extension.digest);
    return detail(extension);
  };
  const settingsDoc = (id) => marasi.documents[id]?.find((d) => d.kind === "marasi.settings");
  const savedBody = (id) => settingsDoc(id)?.body;
  const settingsToken = (id) => {
    const doc = settingsDoc(id);
    return doc ? `${doc.id}.${doc.revision ?? 1}` : "none";
  };
  const detail = (extension) => ({
    ...extension,
    manifest: pack(extension.version).manifest,
    settings: currentSettings(settings, savedBody(extension.id)),
    settings_token: settingsToken(extension.id),
  });
  const byPackage = (id) => marasi.library.find((p) => p.package_id === id);
  const libSettingsState = (pkgId) => {
    const pkg = byPackage(pkgId);
    if (!pkg) return refusal(404, "not_found");
    const entry = marasi.librarySettings[pkgId];
    const overrides = entry && entry.rev > 0 ? { ...entry.overrides } : {};
    const token = entry && entry.rev > 0 ? `ls.${entry.rev}` : "none";
    return {
      package_id: pkgId,
      settings: currentSettings(pkg.manifest?.settings ?? [], overrides),
      overrides,
      settings_token: token,
      ...(entry && entry.rev > 0 ? { updated_at: "2026-12-31T15:23:51Z" } : {}),
    };
  };
  const checkLibSettingsIfMatch = (pkgId, headers) => {
    const raw = headers["If-Match"];
    if (raw === undefined) return null;
    const expected = raw.replace(/^"|"$/g, "");
    const current = libSettingsState(pkgId);
    if (current.status >= 400) return current;
    return expected === current.settings_token ? null : refusal(409, "rig_settings_changed");
  };
  const routes = {
    "GET /service/status": () => ({ project: marasi.path, project_token: "run.1" }),
    "GET /rigs": () => ({ items: marasi.extensions }),
    "GET /rigs/library": () => ({ items: marasi.library }),
    "POST /rigs/library": (_, body) => {
      const added = pack(body.installation_id ? find(body.installation_id).version : "file");
      marasi.library = [...marasi.library.filter((p) => p.package_id !== PKG), added];
      return added;
    },
    [`DELETE /rigs/library/${PKG}`]: () => {
      marasi.library = marasi.library.filter((p) => p.package_id !== PKG);
      delete marasi.librarySettings[PKG];
      return { package_id: PKG };
    },
    [`GET /rigs/library/${PKG}`]: () => byPackage(PKG) ?? refusal(404, "not_found"),
    [`GET /rigs/library/${PKG}/settings`]: () => libSettingsState(PKG),
    [`PUT /rigs/library/${PKG}/settings`]: (_, body, headers) => {
      if (!byPackage(PKG)) return refusal(404, "not_found");
      const conflict = checkLibSettingsIfMatch(PKG, headers);
      if (conflict) return conflict;
      const next = body?.settings;
      if (!next || typeof next !== "object") return refusal(400, "invalid_rig_settings");
      const declaredKeys = new Set((byPackage(PKG).manifest?.settings ?? []).map((s) => s.key));
      for (const k of Object.keys(next)) {
        if (!declaredKeys.has(k)) return refusal(400, "invalid_rig_settings");
      }
      if (Object.keys(next).length === 0) {
        delete marasi.librarySettings[PKG];
      } else {
        const rev = (marasi.librarySettings[PKG]?.rev ?? 0) + 1;
        marasi.librarySettings[PKG] = { overrides: { ...next }, rev };
      }
      return libSettingsState(PKG);
    },
    [`DELETE /rigs/library/${PKG}/settings`]: (_, body, headers) => {
      if (body !== undefined) return refusal(400, "bad_request");
      if (!byPackage(PKG)) return refusal(404, "not_found");
      const conflict = checkLibSettingsIfMatch(PKG, headers);
      if (conflict) return conflict;
      delete marasi.librarySettings[PKG];
      return libSettingsState(PKG);
    },
    ...Object.fromEntries(
      settings.map(({ key }) => [
        `DELETE /rigs/library/${PKG}/settings/${key}`,
        (_, body, headers) => {
          if (body !== undefined) return refusal(400, "bad_request");
          if (!byPackage(PKG)) return refusal(404, "not_found");
          const conflict = checkLibSettingsIfMatch(PKG, headers);
          if (conflict) return conflict;
          const entry = marasi.librarySettings[PKG];
          if (entry && Object.hasOwn(entry.overrides, key)) {
            const { [key]: _, ...rest } = entry.overrides;
            if (Object.keys(rest).length === 0) delete marasi.librarySettings[PKG];
            else marasi.librarySettings[PKG] = { overrides: rest, rev: entry.rev + 1 };
          }
          return libSettingsState(PKG);
        },
      ]),
    ),
    [`POST /rigs/library/${PKG}/auto-include`]: (_, { auto_include }) => Object.assign(byPackage(PKG), { auto_include }),
    [`GET /rigs/library/${PKG}/secrets`]: () => ({ items: Object.keys(marasi.secrets).map((key) => ({ key })) }),
    [`PUT /rigs/library/${PKG}/secrets/API_KEY`]: (_, { value }) => {
      marasi.secrets.API_KEY = value;
      return { key: "API_KEY" };
    },
    "POST /rigs/validate": (_, bytes) => {
      if (bytes !== FILE) return { valid: false, errors: [{ code: "invalid_rig_archive" }], warnings: [] };
      const { digest, manifest } = pack("1");
      return { valid: true, digest, manifest, errors: [], warnings: [] };
    },
    // An upload has its options in the query, a library package in its body.
    "POST /rigs": (query, sent) => {
      const uploaded = sent instanceof Uint8Array;
      if (uploaded && sent !== FILE) return refusal(400, "invalid_rig_archive");
      const body = uploaded ? query : sent;
      marasi.installs.push(body);
      marasi.uploads += uploaded;
      const { version, digest } = uploaded ? pack("1") : byPackage(body.package_id);
      const installed = marasi.extensions.find((e) => e.status !== "removed");
      if (body.replace && body.reattach_from) return refusal(400, "bad_request");
      if (installed && !body.replace) return refusal(409, "rig_already_installed");
      const id = body.reattach_from ?? (body.replace && installed ? installed.id : `new-${marasi.installs.length}`);
      if (body.replace && installed?.digest === digest) return put(installed);
      const holds = body.await_approval || body.reattach_from || (marasi.documents[id] ?? []).length > 0 || !marasi.trusted.includes(digest);
      return put(installation(id, { version, digest, status: holds ? "untrusted" : "enabled" }));
    },
  };
  for (const id of ["old", "older", "empty", "mine", "new-1"]) {
    routes[`GET /rigs/${id}`] = () => (find(id) ? detail(find(id)) : refusal(404, "not_found"));
    routes[`POST /rigs/${id}/approve`] = (_, body) => {
      marasi.approvals.push([id, body]);
      if (body.digest !== find(id).digest) return refusal(409, "rig_changed");
      if (body.settings_token !== undefined && body.settings_token !== settingsToken(id)) return refusal(409, "rig_settings_changed");
      // Merged over what is saved, whatever the prompt showed.
      if (body.settings) {
        const rev = (settingsDoc(id)?.revision ?? 0) + 1;
        marasi.documents[id] = [...(marasi.documents[id] ?? []).filter((d) => d.kind !== "marasi.settings"), saved("s9", { ...savedBody(id), ...body.settings }, rev)];
      }
      return put({ ...find(id), status: "enabled" });
    };
    routes[`GET /documents/rig/${id}`] = () => ({ items: (marasi.documents[id] ?? []).map(({ body, ...meta }) => meta) });
    for (const doc of documents[id] ?? []) routes[`GET /documents/rig/${id}/${doc.id}`] = doc;
    routes[`DELETE /rigs/${id}`] = ({ delete_data }) => {
      const gone = removed(id);
      marasi.extensions = marasi.extensions.filter((e) => e.id !== id);
      if (delete_data) delete marasi.documents[id];
      else marasi.extensions.push(gone);
      return gone;
    };
  }
  const client = fakeServiceClient(routes);
  const connection = writable({ where: "box", returning: false });
  const api = createExtensionsApi(client, connection);
  const store = createExtensionsStore(api);
  const lib = createExtensionLibrary(api, store);
  const prompts = [];
  const toasts = [];
  const covered = [];
  const app = {
    store,
    interfaces: { cover: ({ id, digest, permissions }) => covered.push([id, digest, permissions]) },
    library: lib,
    modalStore: { trigger: ({ component, meta }) => prompts.push([component, meta]) },
    toastStore: { trigger: ({ message }) => toasts.push(message) },
  };
  // The stream drops, and the app reaches the same service again.
  const drop = () => connection.set({ where: "box", returning: true });
  const reconnect = () => {
    client.leave();
    connection.set({ where: "box", returning: false });
  };
  // The same project path, on another machine.
  const switchTo = (where) => {
    connection.set({ where, returning: false });
    client.leave();
  };
  // A service that restarted has other tokens, and the project loads in full.
  const reload = async (path = marasi.path) => {
    marasi.path = path;
    store.clear();
    await store.load();
  };
  return { marasi, routes, client, store, lib, app, prompts, toasts, covered, drop, reconnect, switchTo, reload, view: () => get(lib) };
}
async function opened(options) {
  const all = setup(options);
  await all.store.load();
  all.stop = all.lib.watch();
  await settled();
  return all;
}
const settled = () => new Promise((resolve) => setImmediate(resolve));
const note = (id, body_size = 1000) => ({ id, kind: "notes", body_size });
const saved = (id, body, revision = 1) => ({ id, kind: "marasi.settings", body_size: 20, revision, body });

// Data two uninstalls left behind, and a copy that left none.
const leftBehind = () => ({
  extensions: [removed("older", { updated_at: "2026-12-01T10:00:00Z" }), removed("empty"), removed("old", { updated_at: "2026-12-20T10:00:00Z" })],
  documents: { old: [note("n1"), saved("s1", { colour: 5, header: 7, gone: true })], older: [note("n2")] },
});

test("the library lists its packages, and its writes read it again, as nothing announces them", async () => {
  const { lib, store, marasi, view } = await opened({ library: [], extensions: [installation("mine", { version: "2", digest: "sha256:2" })] });
  assert.deepEqual([view().loaded, view().packages, view().selected], [true, [], null]);

  await lib.addFile(new Uint8Array([80, 75]));
  assert.deepEqual([view().selected.name, view().selected.version, view().selected.permissions], ["Notes", "file", ["traffic:read"]]);
  assert.deepEqual(marasi.installs, [], "saving a file installs nothing");

  // The project's own copy says how it compares, so that is read again too.
  marasi.extensions[0].differs_from_library = false;
  store.onChanged(installation("mine", { version: "2", differs_from_library: true }));
  await lib.addInstalled("mine");
  assert.equal(view().selected.version, "2");
  assert.equal(get(store).installed[0].differsFromLibrary, false);

  await lib.setAutoInclude(PKG, true);
  assert.equal(view().selected.autoInclude, true);
  await lib.remove(PKG);
  assert.deepEqual(view().packages, []);
  assert.equal(get(store).installed.length, 1);
});

test("adding to the project starts an approved version with no saved data, and opens the prompt otherwise", async () => {
  const trusted = await opened({ trusted: ["sha256:1"], extensions: [removed("empty")] });
  trusted.store.setPlace("library");
  await addToProject(trusted.app, trusted.view().selected);
  assert.deepEqual([trusted.prompts, trusted.toasts, get(trusted.store).installed[0].status], [[], ["Notes is running"], "enabled"]);
  assert.equal(get(trusted.store).place, "project");

  const unknown = await opened();
  await addToProject(unknown.app, unknown.view().selected);
  assert.deepEqual(unknown.prompts.map(([component, { ext, copies }]) => [component, ext.id, copies]), [["ApproveExtension", "new-1", undefined]]);
});

test("the project's copy is replaced by the library's in place, which waits for the prompt", async () => {
  const { app, marasi, prompts } = await opened({ trusted: ["sha256:1"], extensions: [installation("mine", { version: "2", digest: "sha256:2" })] });
  await replaceFromLibrary(app, PKG);
  assert.deepEqual(marasi.installs, [{ package_id: PKG, replace: true, await_approval: true }]);
  assert.deepEqual(prompts.map(([, { ext }]) => [ext.id, ext.version, ext.status]), [["mine", "1", "untrusted"]]);
  assert.deepEqual(marasi.ran, []);
});

test("saved data is what removed copies left, newest first, and can be deleted one by one", async () => {
  const { lib, store, view, marasi } = await opened(leftBehind());
  assert.deepEqual(view().copies.map((k) => [k.id, k.saved.documents, k.saved.settings]), [["old", 1, true], ["older", 1, false]]);
  await lib.deleteSaved("old");
  await settled();
  assert.deepEqual([view().copies.map((k) => k.id), Object.keys(marasi.documents)], [["older"], ["older"]]);

  // Restored by another client meanwhile: it is installed, not left behind.
  store.onChanged(installation("older", { status: "untrusted" }));
  await assert.rejects(lib.deleteSaved("older"), { code: "rig_changed" });
  assert.deepEqual(Object.keys(marasi.documents), ["older"]);
});

test("with saved data the prompt opens before anything is installed, with each copy's settings under this version", async () => {
  const { app, marasi, prompts, view } = await opened({ ...leftBehind(), trusted: ["sha256:1"] });
  await addToProject(app, view().selected);
  const [[, { ext, copies }]] = prompts;
  assert.deepEqual(marasi.installs, []);
  assert.deepEqual([ext.id, ext.digest, ext.enabled, ext.settings], [null, "sha256:1", true, { colour: 3, header: "Authorization" }]);
  assert.deepEqual(ext.savedKeys, []);
  // A saved value this version can't use gives way to its default, as in Marasi.
  assert.deepEqual(copies.map((k) => [k.id, k.settings]), [["old", { colour: 5, header: "Authorization" }], ["older", { colour: 3, header: "Authorization" }]]);
});

test("a file starts an approved version with no saved data, replaces an installed copy, and asks otherwise", async () => {
  // A removed copy that left nothing has nothing to restore.
  const approved = await opened({ trusted: ["sha256:1"], extensions: [removed("empty")] });
  assert.equal(await installFile(approved.app, async () => FILE), true);
  assert.deepEqual([approved.prompts, approved.toasts, approved.marasi.installs], [[], ["Notes is running"], [{ replace: true }]]);

  const { extensions, documents } = leftBehind();
  const update = await opened({ extensions: [...extensions, installation("mine", { version: "2", digest: "sha256:2" })], documents });
  await installFile(update.app, async () => FILE);
  assert.deepEqual(update.prompts.map(([, { ext, copies }]) => [ext.id, ext.version, copies]), [["mine", "1", undefined]]);
});

test("a picked file goes to the project and instance it was picked in, or nowhere, which it says", async () => {
  const leaving = [
    ["Project changed", ({ reload }) => reload("/p/two.marasi")],
    ["Connection changed", ({ switchTo }) => switchTo("laptop")],
  ];
  for (const [said, leave] of leaving) {
    for (const add of [installFile, addFileToLibrary]) {
      const all = await opened({ library: [], trusted: ["sha256:1"] });
      assert.equal(await add(all.app, async () => (await leave(all), FILE)), false);
      // Left while the picker was open.
      const at = all.store.place();
      await all.reload("/p/three.marasi");
      assert.equal(await add(all.app, async () => FILE, at), false);
      assert.deepEqual([all.marasi.installs, all.marasi.library, all.prompts, all.toasts], [[], [], [], [said, "Project changed"]]);
    }
  }
});

test("a reconnect to the same project still adds a picked file, once", async () => {
  const reconnects = {
    "while the picker was open": async ({ drop, reconnect }) => (drop(), reconnect()),
    "still under way": async ({ drop, reconnect }) => (drop(), void setImmediate(reconnect)),
    "of a restarted service": async ({ drop, reconnect, reload }) => (drop(), reconnect(), await reload()),
    "noticed only after a call got no answer": async ({ routes, drop, reconnect }) => {
      for (const path of ["POST /rigs", "POST /rigs/library"]) {
        const answer = routes[path];
        routes[path] = () => {
          routes[path] = answer;
          setImmediate(() => (drop(), reconnect()));
          return Promise.reject(unreachable("http://box", new Error("gone")));
        };
      }
    },
    // The answer is lost, not what was asked.
    "after it was sent": async ({ routes, drop, reconnect }) => {
      for (const path of ["POST /rigs", "POST /rigs/library"]) {
        const answer = routes[path];
        routes[path] = (...sent) => {
          routes[path] = answer;
          drop();
          setImmediate(reconnect);
          const answered = answer(...sent);
          return new Promise((resolve) => setImmediate(resolve, answered));
        };
      }
    },
  };
  for (const [when, how] of Object.entries(reconnects)) {
    const all = await opened({ library: [], extensions: [removed("empty")] });
    const at = all.store.place();
    await how(all);
    assert.equal(await installFile(all.app, async () => FILE, at), true, when);
    assert.deepEqual([all.prompts.map(([, { ext }]) => ext.status), all.toasts, get(all.store).installed.length], [["untrusted"], [], 1], when);

    const adds = await opened();
    await how(adds);
    assert.equal(await addToProject(adds.app, adds.view().selected), true, when);
    assert.deepEqual([adds.prompts.length, adds.toasts, get(adds.store).installed.length], [1, [], 1], when);

    const lib = await opened({ library: [] });
    const there = lib.store.place();
    await how(lib);
    assert.equal(await addFileToLibrary(lib.app, async () => FILE, there), true, when);
    assert.deepEqual([lib.view().packages.length, lib.toasts], [1, ["Notes file added to library"]], when);
  }
});

test("a file that is no package says so, with saved data in the project or without", async () => {
  for (const options of [{}, leftBehind()]) {
    const { app, marasi, prompts, toasts } = await opened(options);
    assert.equal(await installFile(app, async () => new Uint8Array([1])), false);
    assert.equal(await installFile(app, () => Promise.reject(new Error("unreadable"))), false);
    assert.deepEqual([marasi.installs, prompts, toasts[0], toasts.length], [[], [], "Not a rig package", 2]);
  }
});

// What is added over saved data: the library's package, or a file of the same one.
const SOURCES = [
  { from: { package_id: PKG }, uploads: 0, add: ({ app, view }) => addToProject(app, view().selected) },
  { from: {}, uploads: 1, library: [], add: ({ app }) => installFile(app, async () => FILE) },
];

// Adds with saved data, up to the prompt.
async function prompted({ add, library = [pack("1")] } = SOURCES[0], options) {
  const all = await opened({ ...leftBehind(), library, ...options });
  assert.equal(await add(all), true);
  const [[, meta]] = all.prompts;
  const prompt = createApprovalPrompt(all.app, meta);
  return { ...all, meta, prompt, shown: () => get(prompt) };
}

test("a file over saved data opens the same prompt as the library's package, before anything is installed", async () => {
  const [library, file] = await Promise.all(SOURCES.map((source) => prompted(source)));
  assert.deepEqual([file.marasi.installs, file.prompts.length], [[], 1]);
  assert.deepEqual([file.meta.ext, file.meta.copies], [library.meta.ext, library.meta.copies]);
});

test("approving installs with the chosen copy's data, or fresh, and starts it only as it was reviewed", async () => {
  for (const source of SOURCES) {
    for (const [restore, id, chosen] of [["older", "older", { reattach_from: "older" }], [null, "new-1", {}]]) {
      // Approved here before, so that a fresh copy would start by itself, with the defaults.
      const { marasi, prompt, shown, toasts } = await prompted(source, { trusted: ["sha256:1"] });
      prompt.setKey("API_KEY", "s3cret");
      prompt.choose(restore);
      prompt.setValue("colour", 8);
      await prompt.approve();
      assert.deepEqual([shown().done, shown().busy, toasts], [true, false, ["Notes is running"]]);
      assert.deepEqual([marasi.installs, marasi.uploads], [[{ ...source.from, ...chosen, await_approval: true }], source.uploads]);
      assert.deepEqual([marasi.approvals, marasi.ran], [[[id, { digest: "sha256:1", settings: { colour: 8 }, settings_token: "none" }]], ["sha256:1"]]);
      // What is typed for one copy is for the package.
      assert.deepEqual(marasi.secrets, { API_KEY: "s3cret" });
    }
  }
});

test("a fresh start whose approval fails waits, instead of running with the defaults", async () => {
  const { marasi, routes, store, prompt, shown, toasts } = await prompted(SOURCES[0], { trusted: ["sha256:1"] });
  const approve = routes["POST /rigs/new-1/approve"];
  routes["POST /rigs/new-1/approve"] = { status: 500, body: { error: "internal_server_error" } };
  prompt.choose(null);
  prompt.setValue("colour", 8);
  await prompt.approve();
  assert.deepEqual([marasi.ran, get(store).waiting.map((e) => e.id), toasts], [[], ["new-1"], ["Not approved"]]);
  // The prompt stays with what was typed, for another try at the same copy.
  assert.deepEqual([shown().done, shown().copies, shown().values.colour], [false, [], 8]);
  routes["POST /rigs/new-1/approve"] = approve;
  await prompt.approve();
  assert.deepEqual([shown().done, marasi.installs.length, marasi.ran], [true, 1, ["sha256:1"]]);
});

test("a library version that changed while it was shown is installed but not approved", async () => {
  const { marasi, prompt, shown } = await prompted();
  marasi.library = [pack("2")];
  await prompt.approve();
  const { ext, notice, done } = shown();
  assert.deepEqual([ext.id, ext.digest, ext.status, notice, done], ["old", "sha256:2", "untrusted", "Rig changed", false]);
  assert.deepEqual([marasi.approvals, marasi.ran], [[], []]);
});

// The prompt of Review, over an installed copy that waits.
async function reviewed(documents = {}) {
  const all = await opened({ extensions: [installation("mine", { status: "untrusted" })], documents });
  await reviewExtension(all.app, "mine");
  const prompt = createApprovalPrompt(all.app, all.prompts[0][1]);
  return { ...all, prompt, shown: () => get(prompt) };
}

test("a setting changed since the prompt showed it is shown, and approved only when asked again", async () => {
  const { marasi, prompt, shown } = await reviewed({ mine: [saved("s1", { colour: 5 })] });
  prompt.setValue("colour", 6);
  // The prompt shows the header at its default, which isn't sent.
  marasi.documents.mine = [saved("s1", { colour: 5, header: "X-Theirs" }, 2)];
  await prompt.approve();
  assert.deepEqual([marasi.approvals, shown().notice, shown().done], [[], "Settings changed", false]);
  assert.deepEqual([shown().values, shown().ext.settings], [{ colour: 6, header: "X-Theirs" }, { colour: 5, header: "X-Theirs" }]);
  await prompt.approve();
  assert.deepEqual([marasi.approvals, shown().done], [[["mine", { digest: "sha256:1", settings: { colour: 6, header: "X-Theirs" }, settings_token: "s1.2" }]], true]);
});

test("a 409 rig_settings_changed refusal on approval re-reads settings, shows Settings changed, and succeeds on retry", async () => {
  // Helper that mutates settings right as POST /rigs/mine/approve arrives (after the pre-approve GET).
  const raceOnce = (routes, mutate) => {
    const original = routes["POST /rigs/mine/approve"];
    routes["POST /rigs/mine/approve"] = (...args) => {
      routes["POST /rigs/mine/approve"] = original;
      mutate();
      return original(...args);
    };
  };

  // Case 1: no settings saved at read ("none"), another client saves a setting before approve commits.
  {
    const { marasi, routes, prompt, shown } = await reviewed();
    prompt.setValue("colour", 6);
    raceOnce(routes, () => {
      marasi.documents.mine = [saved("s1", { header: "X-Theirs" }, 1)];
    });
    await prompt.approve();
    assert.deepEqual([shown().notice, shown().done, marasi.ran], ["Settings changed", false, []]);
    assert.deepEqual([shown().values, shown().ext.settings, shown().ext.settingsToken], [{ colour: 6, header: "X-Theirs" }, { colour: 3, header: "X-Theirs" }, "s1.1"]);

    await prompt.approve();
    assert.deepEqual([shown().done, marasi.ran], [true, ["sha256:1"]]);
    assert.deepEqual(marasi.approvals, [
      ["mine", { digest: "sha256:1", settings: { colour: 6 }, settings_token: "none" }],
      ["mine", { digest: "sha256:1", settings: { colour: 6, header: "X-Theirs" }, settings_token: "s1.1" }],
    ]);
  }

  // Case 2: saved settings at read ("s1.1"), another client updates a setting before approve commits.
  {
    const { marasi, routes, prompt, shown } = await reviewed({ mine: [saved("s1", { colour: 5 }, 1)] });
    prompt.setValue("colour", 6);
    raceOnce(routes, () => {
      marasi.documents.mine = [saved("s1", { colour: 5, header: "X-Updated" }, 2)];
    });
    await prompt.approve();
    assert.deepEqual([shown().notice, shown().done, marasi.ran], ["Settings changed", false, []]);
    assert.deepEqual([shown().values, shown().ext.settings, shown().ext.settingsToken], [{ colour: 6, header: "X-Updated" }, { colour: 5, header: "X-Updated" }, "s1.2"]);

    await prompt.approve();
    assert.deepEqual([shown().done, marasi.ran], [true, ["sha256:1"]]);
    assert.deepEqual(marasi.approvals, [
      ["mine", { digest: "sha256:1", settings: { colour: 6 }, settings_token: "s1.1" }],
      ["mine", { digest: "sha256:1", settings: { colour: 6, header: "X-Updated" }, settings_token: "s1.2" }],
    ]);
  }

  // Case 3: settings document changed without changing effective values (e.g. default saved); still updates ext and shows notice.
  {
    const { marasi, routes, prompt, shown } = await reviewed();
    raceOnce(routes, () => {
      marasi.documents.mine = [saved("s1", { colour: 3 }, 1)];
    });
    await prompt.approve();
    assert.deepEqual([shown().notice, shown().done, marasi.ran, shown().ext.settingsToken], ["Settings changed", false, [], "s1.1"]);

    await prompt.approve();
    assert.deepEqual([shown().done, marasi.ran], [true, ["sha256:1"]]);
    assert.deepEqual(marasi.approvals, [
      ["mine", { digest: "sha256:1", settings_token: "none" }],
      ["mine", { digest: "sha256:1", settings_token: "s1.1" }],
    ]);
  }
});

test("approving covers the interface of the version it was for, and nothing else does", async () => {
  const version = ["mine", "sha256:1", []];
  const here = await reviewed();
  await here.prompt.approve();
  assert.deepEqual(here.covered, [version]);

  const elsewhere = await reviewed();
  elsewhere.store.onChanged(installation("mine"));
  assert.deepEqual([elsewhere.shown().done, elsewhere.covered], [true, []]);
  const put = await reviewed();
  await put.prompt.notNow();
  assert.deepEqual(put.covered, []);

  // It fails, another version comes, and another client approves that one.
  const moved = await reviewed();
  moved.routes["POST /rigs/mine/approve"] = { status: 500, body: { error: "internal_server_error" } };
  await moved.prompt.approve();
  moved.marasi.extensions = [installation("mine", { version: "2", digest: "sha256:2", status: "untrusted" })];
  await moved.prompt.approve();
  assert.equal(moved.shown().notice, "Rig changed");
  moved.store.onChanged(installation("mine", { version: "2", digest: "sha256:2" }));
  assert.deepEqual([moved.shown().done, moved.covered], [true, []]);
});

test("approving untouched defaults saves none of them", async () => {
  const { marasi, prompt } = await reviewed();
  await prompt.approve();
  assert.deepEqual([marasi.approvals, marasi.documents], [[["mine", { digest: "sha256:1", settings_token: "none" }]], {}]);
});

test("Not now installs what was picked, a fresh start too, and it waits", async () => {
  for (const source of SOURCES) {
    for (const [restore, id] of [["older", "older"], [null, "new-1"]]) {
      const { marasi, prompt, shown, store, toasts } = await prompted(source, { trusted: ["sha256:1"] });
      prompt.choose(restore);
      await prompt.notNow();
      assert.deepEqual([shown().done, get(store).waiting.map((e) => e.id)], [true, [id]]);
      assert.deepEqual([marasi.ran, marasi.approvals, toasts, Object.keys(marasi.documents)], [[], [], [], ["old", "older"]]);
    }
  }
});

test("a failed install keeps the prompt and its choice; only closing it again gives that up", async () => {
  const { marasi, routes, prompt, shown, toasts } = await prompted();
  const install = routes["POST /rigs"];
  routes["POST /rigs"] = { status: 500, body: { error: "internal_server_error" } };
  prompt.choose("older");
  await prompt.approve();
  await prompt.close();
  await prompt.notNow();
  assert.deepEqual([shown().done, shown().restore, toasts], [false, "older", ["Not approved", "Not added", "Not added"]]);
  const again = await prompted();
  again.routes["POST /rigs"] = { status: 500, body: { error: "internal_server_error" } };
  await again.prompt.close();
  assert.equal(again.shown().done, false);
  await again.prompt.close();
  assert.equal(again.shown().done, true);

  routes["POST /rigs"] = install;
  await prompt.notNow();
  assert.deepEqual([shown().done, marasi.installs.map((i) => i.reattach_from)], [true, ["older"]]);
});

test("an approval under way can't be closed, and one whose prompt was taken away approves nothing", async () => {
  const hold = (routes) => {
    let release;
    const answer = routes["POST /rigs"];
    const wait = new Promise((resolve) => (release = resolve));
    routes["POST /rigs"] = async (...sent) => (await wait, answer(...sent));
    return release;
  };
  const stays = await prompted();
  let release = hold(stays.routes);
  let approving = stays.prompt.approve();
  await stays.prompt.close();
  await stays.prompt.notNow();
  assert.deepEqual([stays.shown().busy, stays.shown().done], [true, false]);
  release();
  await approving;
  assert.deepEqual([stays.shown().done, stays.toasts, stays.marasi.installs.length], [true, ["Notes is running"], 1]);

  const gone = await prompted();
  release = hold(gone.routes);
  approving = gone.prompt.approve();
  gone.prompt.leave();
  release();
  await approving;
  assert.deepEqual([gone.marasi.approvals, gone.marasi.ran, get(gone.store).waiting.map((e) => e.id)], [[], [], ["old"]]);
});

test("the prompt closes once another client approved or removed what it shows", async () => {
  const { store, prompt, shown, toasts } = await reviewed();
  assert.equal(shown().done, false);
  store.onChanged(installation("mine"));
  assert.deepEqual([shown().done, toasts], [true, []]);
  prompt.leave();
});

test("a prompt left over from another project closes and installs nothing in this one", async () => {
  const { marasi, prompt, shown, store, toasts } = await prompted();
  marasi.path = "/p/two.marasi";
  store.clear();
  await store.load();
  assert.equal(shown().done, true);
  await prompt.notNow();
  await prompt.approve();
  prompt.leave();
  assert.deepEqual([marasi.installs, toasts], [[], []]);
});

test("a reconnect to the same project keeps the prompt and what was typed, and approves with fresh tokens", async () => {
  for (const restarts of [false, true]) {
    for (const open of [reviewed, prompted]) {
      const { client, marasi, routes, prompt, shown, drop, reconnect, reload } = await open();
      prompt.setValue("colour", 8);
      prompt.setKey("API_KEY", "s3cret");
      drop();
      reconnect();
      if (restarts) {
        routes["GET /service/status"] = { project: marasi.path, project_token: "run.2" };
        await reload();
      }
      assert.deepEqual([shown().done, shown().values.colour, shown().keys], [false, 8, { API_KEY: "s3cret" }]);
      await prompt.approve();
      assert.deepEqual([shown().done, marasi.approvals.length, marasi.approvals[0][1].settings.colour, marasi.secrets], [true, 1, 8, { API_KEY: "s3cret" }]);
      const { headers } = client.calls.findLast(({ path }) => path.endsWith("/approve"));
      assert.equal(headers["X-Marasi-Project-Token"], restarts ? "run.2" : "run.1");
    }
  }
});

// Answers `path` only once `release` is called: with what Marasi did then, or nothing done.
function held(routes, path) {
  const answer = routes[path];
  let release;
  const wait = new Promise((resolve) => (release = resolve));
  routes[path] = async (...sent) => {
    const does = answer(...sent);
    await wait;
    return does;
  };
  return () => {
    routes[path] = answer;
    release();
  };
}

test("what the prompt installs goes nowhere once another project opens, even while that one loads", async () => {
  for (const act of ["approve", "notNow", "leave"]) {
    const { marasi, routes, prompt, store, toasts } = await prompted();
    prompt.choose(null);
    marasi.path = "/p/two.marasi";
    const release = held(routes, "GET /service/status");
    store.clear();
    const loading = store.load();
    const acting = prompt[act]();
    await settled();
    release();
    await Promise.all([loading, acting]);
    await settled();
    assert.deepEqual([marasi.installs, toasts], [[], ["Project changed"]], act);
  }
});

test("a service that restarted refuses the old tokens, and the approval goes on with the new ones", async () => {
  for (const open of [reviewed, prompted]) {
    const { marasi, routes, prompt, shown, toasts } = await open();
    routes["GET /service/status"] = { project: marasi.path, project_token: "run.2" };
    for (const path of Object.keys(routes).filter((p) => p.startsWith("POST /rigs") || p.startsWith("GET /rigs/"))) {
      const answer = routes[path];
      routes[path] = (query, body, headers) => (headers["X-Marasi-Project-Token"] === "run.2" ? answer(query, body, headers) : refusal(409, "project_changed"));
    }
    await prompt.approve();
    assert.deepEqual([shown().done, marasi.approvals.length, toasts], [true, 1, ["Notes is running"]]);
  }
});

test("an approval cut off by a lost connection stays open, says so and can be tried again", async () => {
  const { marasi, routes, store, prompt, shown, toasts, drop, reconnect } = await reviewed();
  const approve = routes["POST /rigs/mine/approve"];
  let arrived;
  const sent = new Promise((resolve) => (arrived = resolve));
  let release;
  // It never reached Marasi.
  routes["POST /rigs/mine/approve"] = () => (arrived(), new Promise((resolve) => (release = resolve)));
  prompt.setValue("colour", 8);
  const approving = prompt.approve();
  await sent;
  drop();
  assert.deepEqual([shown().busy, shown().done], [true, false]);
  reconnect();
  release({});
  await approving;
  assert.deepEqual([shown().busy, shown().done, shown().notice, shown().values.colour, toasts], [false, false, "Connection lost", 8, []]);
  routes["POST /rigs/mine/approve"] = approve;
  await store.resync();
  await prompt.approve();
  assert.deepEqual([shown().done, marasi.approvals.length, toasts], [true, 1, ["Notes is running"]]);
});

test("an approval that went through before the connection was lost says so once that shows", async () => {
  const { store, routes, prompt, shown, toasts, drop, reconnect } = await reviewed();
  const release = held(routes, "POST /rigs/mine/approve");
  const approving = prompt.approve();
  await settled();
  drop();
  reconnect();
  release();
  await approving;
  assert.deepEqual([shown().done, shown().notice, toasts], [false, "Connection lost", []]);
  await store.resync();
  assert.deepEqual([shown().done, toasts], [true, ["Notes is running"]]);
});

test("an install over saved data cut off by a lost connection goes on with the copy it made", async () => {
  const { marasi, store, routes, prompt, shown, toasts, drop, reconnect } = await prompted();
  const release = held(routes, "POST /rigs");
  const approving = prompt.approve();
  await settled();
  drop();
  reconnect();
  release();
  await approving;
  assert.deepEqual([shown().done, shown().notice], [false, "Connection lost"]);
  await store.resync();
  assert.deepEqual([shown().done, shown().ext.id, shown().copies], [false, "old", []]);
  await prompt.approve();
  assert.deepEqual([shown().done, marasi.installs.length, marasi.approvals.length, toasts], [true, 1, 1, ["Notes is running"]]);
});

test("an approval whose project or instance was left ends, says so, and only then closes", async () => {
  for (const [said, leave] of [["Project changed", ({ reload }) => reload("/p/two.marasi")], ["Connection changed", ({ switchTo }) => switchTo("laptop")]]) {
    const all = await reviewed();
    const release = held(all.routes, "GET /rigs/mine");
    const approving = all.prompt.approve();
    await settled();
    await leave(all);
    assert.deepEqual([all.shown().busy, all.shown().done], [true, false]);
    release();
    await approving;
    assert.deepEqual([all.shown().done, all.marasi.approvals, all.toasts], [true, [], [said]]);
  }
});

test("a resync reads the library again and keeps the selection; a project switch forgets it", async () => {
  const other = pack("1", { package_id: "acme/other", manifest: { id: "acme/other", name: "Other", version: "1" } });
  const { lib, marasi, view, stop } = await opened({ library: [pack("1"), other] });
  lib.select("acme/other");
  marasi.library = [pack("3"), other];
  await lib.resync();
  assert.deepEqual([view().packages.map((p) => p.version), view().selected.name], [["3", "1"], "Other"]);
  lib.clear();
  assert.deepEqual([view().loaded, view().packages, view().selected], [false, [], null]);
  stop();
});

test("rig.library events read only the named package, refresh matching installed rigs, and ignore own echoes", async () => {
  const other = pack("1", { package_id: "acme/other", manifest: { id: "acme/other", name: "Other", version: "1" } });
  const { lib, store, marasi, routes, client, view, stop } = await opened({
    library: [],
    extensions: [installation("mine", { version: "1", digest: "sha256:1", differs_from_library: false })],
  });
  routes["GET /rigs/library/acme/other"] = () => marasi.library.find((p) => p.package_id === "acme/other") ?? refusal(404, "not_found");

  // External add of an unrelated package: only GET /rigs/library/acme/other runs (no GET /rigs/library or GET /rigs/mine).
  marasi.library.push(other);
  const beforeAdd = client.calls.length;
  await lib.onLibraryChanged({ package_id: "acme/other" });
  assert.deepEqual(
    client.calls.slice(beforeAdd).map((c) => `${c.method} ${c.path}`),
    ["GET /rigs/library/acme/other"],
  );
  assert.deepEqual(view().packages.map((p) => p.packageId), ["acme/other"]);

  // External add of a newer version of PKG: reads only GET /rigs/library/acme/notes AND GET /rigs/mine.
  marasi.library.push(pack("2"));
  marasi.extensions[0].differs_from_library = true;
  const beforeMatch = client.calls.length;
  await lib.onLibraryChanged({ package_id: PKG });
  assert.deepEqual(
    client.calls.slice(beforeMatch).map((c) => `${c.method} ${c.path}`).sort(),
    [`GET /rigs/library/${PKG}`, "GET /rigs/mine"],
  );
  assert.equal(get(store).installed[0].differsFromLibrary, true);

  // External removal drops PKG without reading GET /rigs/library, and refreshes GET /rigs/mine.
  marasi.library = marasi.library.filter((p) => p.package_id !== PKG);
  marasi.extensions[0].differs_from_library = false;
  const beforeRem = client.calls.length;
  await lib.onLibraryRemoved({ package_id: PKG });
  assert.deepEqual(
    client.calls.slice(beforeRem).map((c) => `${c.method} ${c.path}`),
    ["GET /rigs/mine"],
  );
  assert.deepEqual(view().packages.map((p) => p.packageId), ["acme/other"]);
  assert.equal(get(store).installed[0].differsFromLibrary, false);

  // Own addFile / setAutoInclude / remove suppress their echoes with zero extra GETs.
  await lib.addFile(FILE);
  const afterOwnAdd = client.calls.length;
  await lib.onLibraryChanged({ package_id: PKG });
  assert.equal(client.calls.length, afterOwnAdd);

  await lib.setAutoInclude(PKG, true);
  const afterOwnAuto = client.calls.length;
  await lib.onLibraryChanged({ package_id: PKG });
  assert.equal(client.calls.length, afterOwnAuto);

  await lib.remove(PKG);
  const afterOwnRem = client.calls.length;
  await lib.onLibraryRemoved({ package_id: PKG });
  assert.equal(client.calls.length, afterOwnRem);

  stop();
});

test("library global settings load, save with If-Match, distinguish overrides from defaults, and reset per key or all", async () => {
  const { lib, client, view, stop } = await opened();

  // Initial load with no overrides: settings has defaults, overrides is empty, token is "none".
  const loaded = await lib.loadSettings(PKG);
  assert.deepEqual(loaded, {
    packageId: PKG,
    settings: { colour: 3, header: "Authorization" },
    overrides: {},
    settingsToken: "none",
    updatedAt: "",
  });
  assert.deepEqual(view().selectedSettings, loaded);

  // Saving one key sends PUT with { settings: { header: "X-Global" } } and If-Match: none.
  await lib.saveSetting(PKG, "header", "X-Global");
  const put1 = client.calls.findLast((c) => c.method === "PUT" && c.path === `/rigs/library/${PKG}/settings`);
  assert.deepEqual(put1.body, { settings: { header: "X-Global" } });
  assert.equal(put1.headers["If-Match"], "none");
  assert.deepEqual(view().selectedSettings.overrides, { header: "X-Global" });
  assert.deepEqual(view().selectedSettings.settings, { colour: 3, header: "X-Global" });
  assert.equal(view().selectedSettings.settingsToken, "ls.1");
  assert.equal(Object.hasOwn(view().selectedSettings.overrides, "header"), true);
  assert.equal(Object.hasOwn(view().selectedSettings.overrides, "colour"), false);

  // Saving a value equal to the package default still records it as an explicit global override,
  // and concurrent saves serialize cleanly over successive settings_tokens.
  await Promise.all([lib.saveSetting(PKG, "colour", 3), lib.saveSetting(PKG, "header", "X-Pinned")]);
  assert.deepEqual(view().selectedSettings.overrides, { header: "X-Pinned", colour: 3 });
  assert.equal(view().selectedSettings.settingsToken, "ls.3");
  const puts = client.calls.filter((c) => c.method === "PUT" && c.path === `/rigs/library/${PKG}/settings`);
  assert.deepEqual(puts.map((c) => c.headers["If-Match"]), ["none", "ls.1", "ls.2"]);

  // Per-key reset sends DELETE .../settings/{key} with empty body and current If-Match.
  await lib.resetSetting(PKG, "header");
  const delKey = client.calls.findLast((c) => c.method === "DELETE" && c.path === `/rigs/library/${PKG}/settings/header`);
  assert.equal(delKey.body, undefined);
  assert.equal(delKey.headers["If-Match"], "ls.3");
  assert.deepEqual(view().selectedSettings.overrides, { colour: 3 });
  assert.deepEqual(view().selectedSettings.settings, { colour: 3, header: "Authorization" });
  assert.equal(view().selectedSettings.settingsToken, "ls.4");

  // Reset all sends DELETE .../settings with empty body and current If-Match.
  await lib.resetAllSettings(PKG);
  const delAll = client.calls.findLast((c) => c.method === "DELETE" && c.path === `/rigs/library/${PKG}/settings`);
  assert.equal(delAll.body, undefined);
  assert.equal(delAll.headers["If-Match"], "ls.4");
  assert.deepEqual(view().selectedSettings.overrides, {});
  assert.deepEqual(view().selectedSettings.settings, { colour: 3, header: "Authorization" });
  assert.equal(view().selectedSettings.settingsToken, "none");

  stop();
});

test("library global settings refuse 409 rig_settings_changed without overwriting and immediately refresh", async () => {
  const { lib, marasi, view, stop } = await opened({
    librarySettings: { [PKG]: { overrides: { header: "X-Initial" }, rev: 1 } },
  });
  await lib.loadSettings(PKG);
  assert.equal(view().selectedSettings.settingsToken, "ls.1");

  // Another client updates settings on the server while this client still holds ls.1.
  marasi.librarySettings[PKG] = { overrides: { header: "X-Other", colour: 6 }, rev: 2 };

  // Save fails with 409 rig_settings_changed, server keeps X-Other, and store refreshes to ls.2.
  await assert.rejects(lib.saveSetting(PKG, "header", "X-Mine"), { code: "rig_settings_changed" });
  assert.deepEqual(marasi.librarySettings[PKG].overrides, { header: "X-Other", colour: 6 });
  assert.deepEqual(view().selectedSettings.overrides, { header: "X-Other", colour: 6 });
  assert.equal(view().selectedSettings.settingsToken, "ls.2");

  // Per-key reset with stale token also refuses and refreshes.
  marasi.librarySettings[PKG] = { overrides: { header: "X-Third", colour: 6 }, rev: 3 };
  await assert.rejects(lib.resetSetting(PKG, "colour"), { code: "rig_settings_changed" });
  assert.deepEqual(view().selectedSettings.overrides, { header: "X-Third", colour: 6 });
  assert.equal(view().selectedSettings.settingsToken, "ls.3");

  // Reset all with stale expectedToken (e.g. changed while confirm dialog was open) refuses without wiping.
  await assert.rejects(lib.resetAllSettings(PKG, { expectedToken: "ls.2" }), { code: "rig_settings_changed" });
  assert.deepEqual(marasi.librarySettings[PKG].overrides, { header: "X-Third", colour: 6 });

  // Retrying with the refreshed state succeeds.
  await lib.resetAllSettings(PKG);
  assert.deepEqual(view().selectedSettings.overrides, {});
  assert.equal(view().selectedSettings.settingsToken, "none");

  stop();
});

test("rig.library.settings.updated refreshes loaded or selected packages live, ignores own echoes, and cleans up on removal", async () => {
  const other = pack("1", { package_id: "acme/other", manifest: { id: "acme/other", name: "Other", version: "1", settings } });
  const { lib, marasi, routes, client, view, stop } = await opened({ library: [pack("1"), other] });
  routes["GET /rigs/library/acme/other/settings"] = () => ({
    package_id: "acme/other",
    settings: { colour: 3, header: "Authorization" },
    overrides: {},
    settings_token: "none",
  });

  await lib.loadSettings(PKG);

  // Own write echo is suppressed (zero extra GETs).
  await lib.saveSetting(PKG, "header", "X-Own");
  const afterOwn = client.calls.length;
  await lib.onLibrarySettingsUpdated({ package_id: PKG, settings_token: "ls.1", override_count: 1 });
  assert.equal(client.calls.length, afterOwn);

  // External change on PKG triggers GET .../settings and updates store live.
  marasi.librarySettings[PKG] = { overrides: { header: "X-Remote", colour: 7 }, rev: 2 };
  const beforeExt = client.calls.length;
  await lib.onLibrarySettingsUpdated({ package_id: PKG, settings_token: "ls.2", override_count: 2 });
  assert.deepEqual(
    client.calls.slice(beforeExt).map((c) => `${c.method} ${c.path}`),
    [`GET /rigs/library/${PKG}/settings`],
  );
  assert.deepEqual(view().selectedSettings.overrides, { header: "X-Remote", colour: 7 });
  assert.equal(view().selectedSettings.settingsToken, "ls.2");

  // External change on an unloaded, unselected package triggers no GET.
  const beforeUnloaded = client.calls.length;
  await lib.onLibrarySettingsUpdated({ package_id: "acme/other", settings_token: "other.1", override_count: 1 });
  assert.equal(client.calls.length, beforeUnloaded);

  // External package update (e.g. manifest pruned an override) refreshes loaded global settings.
  marasi.librarySettings[PKG] = { overrides: { header: "X-Remote" }, rev: 3 };
  await lib.onLibraryChanged({ package_id: PKG });
  assert.deepEqual(view().selectedSettings.overrides, { header: "X-Remote" });
  assert.equal(view().selectedSettings.settingsToken, "ls.3");

  // Resync also refreshes loaded global settings.
  marasi.librarySettings[PKG] = { overrides: { header: "X-Resynced" }, rev: 4 };
  await lib.resync();
  assert.deepEqual(view().selectedSettings.overrides, { header: "X-Resynced" });

  // Removal clears cached global settings.
  await lib.remove(PKG);
  assert.equal(view().librarySettings[PKG], undefined);

  stop();
});
