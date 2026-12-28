// The Extension library and what is added from it, over a fake Marasi that
// keeps the rules of the real one: a digest approved before starts at once
// unless it brings saved data or the install asks to wait, saved data comes
// back only with an install, and never together with replace.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { addToProject, approveShown, installFile, postpone, replaceFromLibrary } from "../lib/extensions/approval.js";
import { createExtensionsApi } from "./extensionsApi.js";
import { createExtensionLibrary } from "./createExtensionLibrary.js";
import { createExtensionsStore } from "./createExtensionsStore.js";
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

function setup({ library = [pack("1")], extensions = [], trusted = [], documents = {} } = {}) {
  const marasi = { path: "/p/one.marasi", library, extensions, trusted, documents, installs: [], uploads: 0, approvals: [], ran: [], secrets: {} };
  const find = (id) => marasi.extensions.find((e) => e.id === id);
  const put = (extension) => {
    marasi.extensions = [...marasi.extensions.filter((e) => e.id !== extension.id), extension];
    if (extension.status === "enabled") marasi.ran.push(extension.digest);
    return { ...extension, manifest: pack(extension.version).manifest };
  };
  const byPackage = (id) => marasi.library.find((p) => p.package_id === id);
  const routes = {
    "GET /service/status": () => ({ project: marasi.path, project_token: "run.1" }),
    "GET /extensions": () => ({ items: marasi.extensions }),
    "GET /extensions/library": () => ({ items: marasi.library }),
    "POST /extensions/library": (_, body) => {
      const added = pack(body.installation_id ? find(body.installation_id).version : "file");
      marasi.library = [...marasi.library.filter((p) => p.package_id !== PKG), added];
      return added;
    },
    [`DELETE /extensions/library/${PKG}`]: () => {
      marasi.library = [];
      return { package_id: PKG };
    },
    [`POST /extensions/library/${PKG}/auto-include`]: (_, { auto_include }) => Object.assign(byPackage(PKG), { auto_include }),
    [`GET /extensions/library/${PKG}/secrets`]: () => ({ items: Object.keys(marasi.secrets).map((key) => ({ key })) }),
    [`PUT /extensions/library/${PKG}/secrets/API_KEY`]: (_, { value }) => {
      marasi.secrets.API_KEY = value;
      return { key: "API_KEY" };
    },
    "POST /extensions/validate": (_, bytes) => {
      if (bytes !== FILE) return { valid: false, errors: [{ code: "invalid_extension_archive" }], warnings: [] };
      const { digest, manifest } = pack("1");
      return { valid: true, digest, manifest, errors: [], warnings: [] };
    },
    // An upload has its options in the query, a library package in its body.
    "POST /extensions": (query, sent) => {
      const uploaded = sent instanceof Uint8Array;
      if (uploaded && sent !== FILE) return refusal(400, "invalid_extension_archive");
      const body = uploaded ? query : sent;
      marasi.installs.push(body);
      marasi.uploads += uploaded;
      const { version, digest } = uploaded ? pack("1") : byPackage(body.package_id);
      const installed = marasi.extensions.find((e) => e.status !== "removed");
      if (body.replace && body.reattach_from) return refusal(400, "bad_request");
      if (installed && !body.replace) return refusal(409, "extension_already_installed");
      const id = body.reattach_from ?? (body.replace && installed ? installed.id : `new-${marasi.installs.length}`);
      if (body.replace && installed?.digest === digest) return put(installed);
      const holds = body.await_approval || body.reattach_from || (marasi.documents[id] ?? []).length > 0 || !marasi.trusted.includes(digest);
      return put(installation(id, { version, digest, status: holds ? "untrusted" : "enabled" }));
    },
  };
  for (const id of ["old", "older", "empty", "mine", "new-1"]) {
    routes[`GET /extensions/${id}`] = () => (find(id) ? put(find(id)) : refusal(404, "not_found"));
    routes[`POST /extensions/${id}/approve`] = (_, body) => {
      marasi.approvals.push([id, body]);
      if (body.digest !== find(id).digest) return refusal(409, "extension_changed");
      return put({ ...find(id), status: "enabled" });
    };
    routes[`GET /documents/extension/${id}`] = () => ({ items: (marasi.documents[id] ?? []).map(({ body, ...meta }) => meta) });
    for (const doc of documents[id] ?? []) routes[`GET /documents/extension/${id}/${doc.id}`] = doc;
    routes[`DELETE /extensions/${id}`] = ({ delete_data }) => {
      const gone = removed(id);
      marasi.extensions = marasi.extensions.filter((e) => e.id !== id);
      if (delete_data) delete marasi.documents[id];
      else marasi.extensions.push(gone);
      return gone;
    };
  }
  const client = fakeServiceClient(routes);
  const store = createExtensionsStore(createExtensionsApi(client));
  const lib = createExtensionLibrary(store);
  const prompts = [];
  const toasts = [];
  const app = {
    store,
    library: lib,
    modalStore: { trigger: ({ component, meta }) => prompts.push([component, meta]) },
    toastStore: { trigger: ({ message }) => toasts.push(message) },
  };
  return { marasi, routes, client, store, lib, app, prompts, toasts, view: () => get(lib) };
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
const saved = (id, body) => ({ id, kind: "marasi.settings", body_size: 20, body });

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

test("adding to the project starts an approved version with no kept data, and opens the prompt otherwise", async () => {
  const trusted = await opened({ trusted: ["sha256:1"], extensions: [removed("empty")] });
  trusted.store.setPlace("library");
  await addToProject(trusted.app, trusted.view().selected);
  assert.deepEqual([trusted.prompts, trusted.toasts, get(trusted.store).installed[0].status], [[], ["Notes is running"], "enabled"]);
  assert.equal(get(trusted.store).place, "project");

  const unknown = await opened();
  await addToProject(unknown.app, unknown.view().selected);
  assert.deepEqual(unknown.prompts.map(([component, { ext, kept }]) => [component, ext.id, kept]), [["ApproveExtension", "new-1", undefined]]);
});

test("the project's copy is replaced by the library's in place, which waits for the prompt", async () => {
  const { app, marasi, prompts } = await opened({ trusted: ["sha256:1"], extensions: [installation("mine", { version: "2", digest: "sha256:2" })] });
  await replaceFromLibrary(app, PKG);
  assert.deepEqual(marasi.installs, [{ package_id: PKG, replace: true, await_approval: true }]);
  assert.deepEqual(prompts.map(([, { ext }]) => [ext.id, ext.version, ext.status]), [["mine", "1", "untrusted"]]);
  assert.deepEqual(marasi.ran, []);
});

test("kept data is what removed copies left, newest first, and can be deleted one by one", async () => {
  const { lib, store, view, marasi } = await opened(leftBehind());
  assert.deepEqual(view().kept.map((k) => [k.id, k.saved.documents, k.saved.settings]), [["old", 1, true], ["older", 1, false]]);
  await lib.deleteKept("old");
  await settled();
  assert.deepEqual([view().kept.map((k) => k.id), Object.keys(marasi.documents)], [["older"], ["older"]]);

  // Restored by another client meanwhile: it is installed, not left behind.
  store.onChanged(installation("older", { status: "untrusted" }));
  await assert.rejects(lib.deleteKept("older"), { code: "extension_changed" });
  assert.deepEqual(Object.keys(marasi.documents), ["older"]);
});

test("with kept data the prompt opens before anything is installed, with each copy's settings under this version", async () => {
  const { app, marasi, prompts, view } = await opened({ ...leftBehind(), trusted: ["sha256:1"] });
  await addToProject(app, view().selected);
  const [[, { ext, kept, project }]] = prompts;
  assert.deepEqual([marasi.installs, project], [[], "/p/one.marasi"]);
  assert.deepEqual([ext.id, ext.digest, ext.enabled, ext.settings], [null, "sha256:1", true, { colour: 3, header: "Authorization" }]);
  // Its missing keys can be typed before it is installed.
  assert.deepEqual(ext.savedKeys, []);
  await app.library.saveKey(PKG, "API_KEY", "s3cret");
  assert.deepEqual([await app.library.savedKeys(ext), marasi.secrets, marasi.installs], [["API_KEY"], { API_KEY: "s3cret" }, []]);
  // A saved value this version can't use gives way to its default, as in Marasi.
  assert.deepEqual(kept.map((k) => [k.id, k.settings]), [["old", { colour: 5, header: "Authorization" }], ["older", { colour: 3, header: "Authorization" }]]);
});

test("a file starts an approved version with no kept data, replaces an installed copy, and asks otherwise", async () => {
  // A removed copy that left nothing has nothing to restore.
  const approved = await opened({ trusted: ["sha256:1"], extensions: [removed("empty")] });
  assert.equal(await installFile(approved.app, async () => FILE), true);
  assert.deepEqual([approved.prompts, approved.toasts, approved.marasi.installs], [[], ["Notes is running"], [{ replace: true }]]);

  const { extensions, documents } = leftBehind();
  const update = await opened({ extensions: [...extensions, installation("mine", { version: "2", digest: "sha256:2" })], documents });
  await installFile(update.app, async () => FILE);
  assert.deepEqual(update.prompts.map(([, { ext, kept }]) => [ext.id, ext.version, kept]), [["mine", "1", undefined]]);
});

test("a file that is no package says so, with kept data in the project or without", async () => {
  for (const options of [{}, leftBehind()]) {
    const { app, marasi, prompts, toasts } = await opened(options);
    assert.equal(await installFile(app, async () => new Uint8Array([1])), false);
    assert.equal(await installFile(app, () => Promise.reject(new Error("unreadable"))), false);
    assert.deepEqual([marasi.installs, prompts, toasts[0], toasts.length], [[], [], "Not an extension package", 2]);
  }
});

// What is added over kept data: the library's package, or a file of the same one.
const SOURCES = [
  { from: { package_id: PKG }, uploads: 0, add: ({ app, view }) => addToProject(app, view().selected) },
  { from: {}, uploads: 1, library: [], add: ({ app }) => installFile(app, async () => FILE) },
];

// Adds with kept data, up to the prompt.
async function prompted({ add, library = [pack("1")] } = SOURCES[0], options) {
  const all = await opened({ ...leftBehind(), library, ...options });
  assert.equal(await add(all), true);
  return { ...all, meta: all.prompts[0][1] };
}

test("a file over kept data opens the same prompt as the library's package, before anything is installed", async () => {
  const [library, file] = await Promise.all(SOURCES.map((source) => prompted(source)));
  assert.deepEqual([file.marasi.installs, file.prompts.length], [[], 1]);
  const { from: _, ...shown } = file.meta;
  const { from: __, ...expected } = library.meta;
  assert.deepEqual(shown, expected);
});

test("approving installs with the chosen copy's data, or fresh, and starts it only as it was reviewed", async () => {
  for (const source of SOURCES) {
    for (const [restore, id, chosen] of [["older", "older", { reattach_from: "older" }], [null, "new-1", {}]]) {
      // Approved here before, so that a fresh copy would start by itself, with the defaults.
      const { app, marasi, meta } = await prompted(source, { trusted: ["sha256:1"] });
      const { approved, extension } = await approveShown(app, meta, restore, { settings: { colour: 8 } });
      assert.deepEqual([approved, extension.id, extension.status], [true, id, "enabled"]);
      assert.deepEqual([marasi.installs, marasi.uploads], [[{ ...source.from, ...chosen, await_approval: true }], source.uploads]);
      assert.deepEqual([marasi.approvals, marasi.ran], [[[id, { digest: "sha256:1", settings: { colour: 8 } }]], ["sha256:1"]]);
      assert.deepEqual(Object.keys(marasi.documents), ["old", "older"]);
    }
  }
});

test("a library version that changed while it was shown is installed but not approved", async () => {
  const { app, marasi, meta } = await prompted();
  marasi.library = [pack("2")];
  let added;
  const { approved, extension } = await approveShown(app, meta, "old", { onInstalled: (ext) => (added = ext) });
  assert.deepEqual([approved, extension.id, extension.digest, extension.status], [false, "old", "sha256:2", "untrusted"]);
  assert.equal(added.digest, "sha256:2");
  assert.deepEqual(marasi.ran, []);
});

test("Not now installs what was picked, a fresh start too, and it waits", async () => {
  for (const source of SOURCES) {
    for (const [restore, id] of [["older", "older"], [null, "new-1"]]) {
      const { app, marasi, meta, store, toasts } = await prompted(source, { trusted: ["sha256:1"] });
      await postpone(app, meta, restore);
      assert.deepEqual(get(store).waiting.map((e) => e.id), [id]);
      assert.deepEqual([marasi.ran, marasi.approvals, toasts, Object.keys(marasi.documents)], [[], [], [], ["old", "older"]]);
    }
  }
});

test("a prompt left over from another project installs nothing in this one", async () => {
  const { app, marasi, meta, store, toasts } = await prompted();
  marasi.path = "/p/two.marasi";
  store.clear();
  await store.load();
  await postpone(app, meta, "old");
  await assert.rejects(approveShown(app, meta, "old"));
  assert.deepEqual([marasi.installs, toasts], [[], []]);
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
