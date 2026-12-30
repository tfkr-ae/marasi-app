// The extensions store over the real API mapping and a fake Marasi: an
// instance holding one project's extensions, which checks the Project and
// Extension tokens as Marasi does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { isSuperseded } from "../lib/service/errors.js";
import { timed } from "../lib/testTime.js";
import { createExtensionsApi } from "./extensionsApi.js";
import { createExtensionsStore } from "./createExtensionsStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const summary = (id, fields = {}) => ({
  id,
  name: id,
  package_id: `acme/${id}`,
  version: "1.0.0",
  author: "Acme",
  description: "",
  state: "installed",
  status: "enabled",
  enabled: true,
  digest: `sha256:${id}`,
  rig_token: `token-${id}`,
  permissions: ["hooks:read"],
  differs_from_library: false,
  installed_at: "2026-12-28T10:00:00Z",
  updated_at: "2026-12-28T10:00:00Z",
  ...fields,
});
const manifest = (id) => ({ id: `acme/${id}`, name: id, version: "1.0.0", settings: [{ key: "colour", label: "Colour", type: "number", default: 3 }, { key: "header", label: "Header", type: "text", default: "Authorization" }], secrets: [{ key: "API_KEY", label: "API key" }] });
const line = (n, text = `line ${n}`) => ({ time: `2026-12-28T10:00:00.${String(n).padStart(9, "0")}Z`, level: "info", source: "print", text });
const refusal = (status, error) => ({ status, body: { error, message: error } });
const doc = (id, kind, body_size) => ({ id, kind, body_size, attachment_count: 0 });

// `marasi` is the instance's state, changed by the test as another client
// would; `routes` can be overridden to hold an answer back.
function setup(extensions = [summary("zeta"), summary("alpha")]) {
  const marasi = { path: "/p/one.marasi", token: "run.1", extensions, logs: {}, documents: {}, settings: { colour: 3, header: "Authorization" }, settingsDoc: null, secrets: {} };
  const find = (id) => marasi.extensions.find((e) => e.id === id);
  const checked = (id, answer) => (query, body, headers) => {
    const project = headers["X-Marasi-Project-Token"];
    if (project !== undefined && project !== marasi.token) return refusal(409, "project_changed");
    const token = headers["X-Marasi-Rig-Token"];
    if (id && token !== undefined && token !== find(id)?.rig_token) return refusal(409, "rig_changed");
    if (id && !find(id)) return refusal(404, "not_found");
    return answer(query, body);
  };
  const routes = {
    "GET /service/status": () => ({ project: marasi.path, project_token: marasi.token }),
    "GET /rigs": checked(null, () => ({ items: marasi.extensions })),
  };
  const settingsToken = () => (marasi.settingsDoc ? `${marasi.settingsDoc.id}.${marasi.settingsDoc.revision}` : "none");
  for (const id of ["alpha", "zeta", "beta"]) {
    routes[`GET /rigs/${id}`] = checked(id, () => ({ ...find(id), manifest: manifest(id), index: { hooks: [], routes: {} }, settings: marasi.settings, settings_token: settingsToken() }));
    routes[`GET /rigs/${id}/logs`] = checked(id, () => ({ items: marasi.logs[id] ?? [] }));
    // The settings Document, checked by its revision as Marasi does.
    const saveSettings = (body) => {
      marasi.settings = { colour: 3, header: "Authorization", ...body };
      marasi.settingsDoc = { id: "s1", kind: "marasi.settings", body, body_size: 2, revision: (marasi.settingsDoc?.revision ?? 0) + 1 };
      return marasi.settingsDoc;
    };
    routes[`POST /documents/rig/${id}`] = checked(id, (_, { body }) => (marasi.settingsDoc ? refusal(409, "rig_settings_exist") : saveSettings(body)));
    routes[`PUT /documents/rig/${id}/s1`] = (query, sent, headers) =>
      checked(id, () => {
        if (!marasi.settingsDoc) return refusal(404, "not_found");
        return headers["If-Match"] === `"${marasi.settingsDoc.revision}"` ? saveSettings(sent.body) : refusal(412, "revision_conflict");
      })(query, sent, headers);
    routes[`GET /rigs/library/acme/${id}/secrets`] = () => ({ items: Object.keys(marasi.secrets).map((key) => ({ key, updated_at: "2026-12-28T10:00:00Z" })) });
    routes[`PUT /rigs/library/acme/${id}/secrets/API_KEY`] = (_, { value }) => {
      marasi.secrets.API_KEY = value;
      return { key: "API_KEY", updated_at: "2026-12-28T10:00:00Z" };
    };
    routes[`GET /documents/rig/${id}`] = checked(id, ({ cursor, kind }) => {
      if (kind) return { items: marasi.settingsDoc ? [marasi.settingsDoc] : [], next_cursor: null };
      const [page, next] = cursor ? [1, null] : [0, "more"];
      const pages = marasi.documents[id] ?? [[]];
      return { items: pages[page] ?? [], next_cursor: pages.length > 1 ? next : null };
    });
    routes[`POST /rigs/${id}/enable`] = checked(id, (_, { enabled }) => {
      Object.assign(find(id), { enabled, status: enabled ? "enabled" : "disabled", rig_token: enabled ? `token-${id}` : undefined });
      return { ...find(id), manifest: manifest(id) };
    });
    routes[`POST /rigs/${id}/approve`] = checked(id, (_, { digest, settings_token }) => {
      if (digest !== find(id).digest) return refusal(409, "rig_changed");
      if (settings_token !== undefined && settings_token !== settingsToken()) return refusal(409, "rig_settings_changed");
      Object.assign(find(id), { status: "enabled", rig_token: `token-${id}` });
      return { ...find(id), manifest: manifest(id), settings: marasi.settings, settings_token: settingsToken() };
    });
    routes[`DELETE /rigs/${id}`] = checked(id, ({ delete_data }) => {
      const gone = { ...find(id), state: "removed", status: "removed", enabled: false, rig_token: undefined };
      marasi.extensions = marasi.extensions.flatMap((e) => (e.id !== id ? [e] : delete_data ? [] : [gone]));
      return gone;
    });
  }
  const client = fakeServiceClient(routes);
  const store = createExtensionsStore(createExtensionsApi(client));
  return { marasi, routes, client, store, view: () => get(store) };
}

const names = (extensions) => extensions.map((e) => e.name);
const texts = (view) => view.selected.logs.map((l) => l.text);
// An answer the test releases when it chooses.
function held(answer) {
  let release;
  const wait = new Promise((resolve) => (release = resolve));
  const route = async (...args) => {
    const taken = await answer(...args);
    await wait;
    return taken;
  };
  return { route, release };
}
const settled = () => new Promise((resolve) => setImmediate(resolve));

test("loading lists the installed extensions by name, apart from what removed ones left behind", async () => {
  const { store, view } = setup([summary("zeta", { status: "untrusted", trust_reason: "untrusted_digest" }), summary("alpha"), summary("beta", { state: "removed", status: "removed" })]);
  assert.equal(view().loaded, false);
  await store.load();
  assert.equal(view().loaded, true);
  assert.deepEqual(names(view().installed), ["alpha", "zeta"]);
  assert.deepEqual(names(view().removed), ["beta"]);
  assert.equal(view().installed[1].status, "untrusted");
  assert.equal(view().selected.name, "alpha");
});

test("every write carries the Project token, and the Extension token only while the extension has one", async () => {
  const { store, client, view } = setup();
  await store.load();
  await store.setEnabled("alpha", false);
  assert.equal(view().installed[0].status, "disabled");
  await store.setEnabled("alpha", true);
  await store.uninstall("alpha");
  const writes = client.calls.filter((c) => c.method !== "GET");
  assert.deepEqual(
    writes.map((c) => c.headers),
    [
      { "X-Marasi-Project-Token": "run.1", "X-Marasi-Rig-Token": "token-alpha" },
      { "X-Marasi-Project-Token": "run.1" },
      { "X-Marasi-Project-Token": "run.1", "X-Marasi-Rig-Token": "token-alpha" },
    ],
  );
});

test("a write refused because the extension changed reads it again, so the next one goes through", async () => {
  const { store, marasi, view } = setup();
  await store.load();
  Object.assign(marasi.extensions[1], { version: "2.0.0", rig_token: "token-new" });
  await assert.rejects(store.setEnabled("alpha", false), { code: "rig_changed" });
  assert.equal(view().installed[0].version, "2.0.0");
  await store.setEnabled("alpha", false);
  assert.equal(view().installed[0].enabled, false);
});

test("a write refused because the project reopened takes its new token; another project's extensions wait for its load", async () => {
  const { store, marasi, view } = setup();
  await store.load();
  marasi.token = "run.2";
  await assert.rejects(store.setEnabled("alpha", false), { code: "project_changed" });
  await store.setEnabled("alpha", false);

  Object.assign(marasi, { path: "/p/two.marasi", token: "run.3", extensions: [summary("beta")] });
  await assert.rejects(store.setEnabled("alpha", true), { code: "project_changed" });
  assert.deepEqual(names(view().installed), ["alpha", "zeta"]);
  store.clear();
  await store.load();
  assert.deepEqual(names(view().installed), ["beta"]);
});

test("another client's changes show from their events", async () => {
  const { store, marasi, view } = setup();
  await store.load();
  store.onChanged(summary("beta", { status: "untrusted" }));
  store.onChanged(summary("alpha", { status: "error", error_code: "lua_error", error_message: "hooks.lua:3: oops" }));
  assert.deepEqual(view().installed.map((e) => [e.name, e.status, e.error]), [
    ["alpha", "error", "hooks.lua:3: oops"],
    ["beta", "untrusted", ""],
    ["zeta", "enabled", ""],
  ]);

  // The event doesn't say whether the saved data went too, so the list does.
  marasi.extensions = [summary("zeta")];
  await store.onRemoved(summary("alpha", { state: "removed", status: "removed" }));
  assert.deepEqual([names(view().installed), names(view().removed)], [["zeta"], []]);
});

test("an event that arrives while an older read or write is out wins over its answer", async () => {
  const { store, routes, view } = setup();
  const list = held(routes["GET /rigs"]);
  routes["GET /rigs"] = list.route;
  const loading = store.load();
  await settled();
  store.onChanged(summary("alpha", { version: "3.0.0" }));
  list.release();
  await loading;
  assert.equal(view().installed[0].version, "3.0.0");

  const enable = held(() => summary("alpha", { status: "disabled", enabled: false }));
  routes["POST /rigs/alpha/enable"] = enable.route;
  const writing = store.setEnabled("alpha", false);
  await settled();
  store.onChanged(summary("alpha", { version: "4.0.0" }));
  enable.release();
  await writing;
  assert.deepEqual([view().installed[0].version, view().installed[0].enabled], ["4.0.0", true]);
});

test("uninstalling keeps the saved data unless told to delete it", async () => {
  const { store, client, view } = setup();
  await store.load();
  await store.uninstall("alpha");
  assert.deepEqual([names(view().installed), names(view().removed)], [["zeta"], ["alpha"]]);
  await store.uninstall("zeta", { deleteData: true });
  assert.deepEqual([names(view().installed), names(view().removed)], [[], ["alpha"]]);
  assert.deepEqual(client.calls.filter((c) => c.method === "DELETE").map((c) => c.query ?? {}), [{}, { delete_data: true }]);
});

test("installing a file puts it in the project, over an installed copy of the same package", async () => {
  const { store, marasi, routes, client, view } = setup();
  await store.load();
  const file = new Uint8Array([80, 75, 3, 4]);
  let sent;
  routes["POST /rigs"] = (_, bytes) => {
    sent = bytes;
    Object.assign(marasi.extensions[1], { version: "2.0.0", digest: "sha256:new", status: "untrusted", rig_token: undefined, replaced_permissions: [] });
    return { ...marasi.extensions[1], manifest: manifest("alpha") };
  };
  const installed = await store.install({ bytes: file }, { replace: true });
  assert.equal(sent, file);
  const call = client.calls.find((c) => c.path === "/rigs" && c.method === "POST");
  assert.deepEqual([call.query, call.headers], [{ replace: true }, { "X-Marasi-Project-Token": "run.1" }]);
  assert.deepEqual([installed.id, installed.status, installed.replacedPermissions, installed.manifest.version], ["alpha", "untrusted", [], "1.0.0"]);
  assert.deepEqual(view().waiting.map((e) => [e.name, e.version]), [["alpha", "2.0.0"]]);
});

test("approving starts only the version that was shown; a changed one is handed back to review", async () => {
  const { store, marasi, client, view } = setup([summary("alpha", { status: "untrusted", rig_token: undefined })]);
  await store.load();
  const shown = await store.details("alpha");
  Object.assign(marasi.extensions[0], { version: "2.0.0", digest: "sha256:new", permissions: ["network"] });

  const refused = await store.approve("alpha", shown.digest);
  assert.equal(refused.approved, false);
  assert.deepEqual([refused.extension.version, refused.extension.digest, refused.extension.permissions], ["2.0.0", "sha256:new", ["network"]]);
  assert.equal(view().installed[0].status, "untrusted");

  const { approved, extension } = await store.approve("alpha", refused.extension.digest, { settings: { colour: 5 } });
  assert.deepEqual([approved, extension.status, view().installed[0].status, view().waiting], [true, "enabled", "enabled", []]);
  assert.deepEqual(
    client.calls.filter((c) => c.path.endsWith("/approve")).map((c) => c.body),
    [{ digest: "sha256:alpha" }, { digest: "sha256:new", settings: { colour: 5 } }],
  );
});

test("approving with a stale settings token refuses with the current settings, for both none and saved settings", async () => {
  const { store, marasi, client, view } = setup([summary("alpha", { status: "untrusted", rig_token: undefined })]);
  await store.load();
  const shown = await store.details("alpha");
  assert.equal(shown.settingsToken, "none");

  // None -> saved settings after the read.
  marasi.settings = { colour: 7, header: "Authorization" };
  marasi.settingsDoc = { id: "s1", kind: "marasi.settings", body_size: 2, revision: 1 };
  const firstRefusal = await store.approve("alpha", shown.digest, { settingsToken: shown.settingsToken });
  assert.deepEqual([firstRefusal.approved, firstRefusal.extension.settings.colour, firstRefusal.extension.settingsToken], [false, 7, "s1.1"]);
  assert.equal(view().installed[0].status, "untrusted");

  // Saved -> changed settings after the second read.
  marasi.settings = { colour: 8, header: "X-Other" };
  marasi.settingsDoc = { id: "s1", kind: "marasi.settings", body_size: 2, revision: 2 };
  const secondRefusal = await store.approve("alpha", firstRefusal.extension.digest, { settingsToken: firstRefusal.extension.settingsToken });
  assert.deepEqual([secondRefusal.approved, secondRefusal.extension.settings, secondRefusal.extension.settingsToken], [false, { colour: 8, header: "X-Other" }, "s1.2"]);
  assert.equal(view().installed[0].status, "untrusted");

  const { approved, extension } = await store.approve("alpha", secondRefusal.extension.digest, {
    settings: { colour: 8, header: "X-Other" },
    settingsToken: secondRefusal.extension.settingsToken,
  });
  assert.deepEqual([approved, extension.status, view().waiting], [true, "enabled", []]);
  assert.deepEqual(
    client.calls.filter((c) => c.path.endsWith("/approve")).map((c) => c.body),
    [
      { digest: "sha256:alpha", settings_token: "none" },
      { digest: "sha256:alpha", settings_token: "s1.1" },
      { digest: "sha256:alpha", settings: { colour: 8, header: "X-Other" }, settings_token: "s1.2" },
    ],
  );
});

test("opening a project hands over the extensions that wait once; a resync and later arrivals don't", async () => {
  const waiting = (id) => summary(id, { status: "untrusted", rig_token: undefined });
  const { store, view } = setup([summary("zeta"), waiting("alpha")]);
  assert.deepEqual(store.takeWaiting(), []);
  await store.load();
  assert.deepEqual(names(store.takeWaiting()), ["alpha"]);
  assert.deepEqual(store.takeWaiting(), []);
  store.onChanged(waiting("beta"));
  await store.resync();
  assert.deepEqual(store.takeWaiting(), []);
  assert.deepEqual(names(view().waiting), ["alpha"]);
  store.clear();
  await store.load();
  store.clear();
  assert.deepEqual(store.takeWaiting(), [], "the project was left before the researcher was told");
});

test("a call made while a project loads leaves it the extensions that wait, and carries the Project token", async () => {
  const { store } = setup([summary("alpha", { status: "untrusted", rig_token: undefined })]);
  let sent;
  const loaded = store.load().then(() => names(store.takeWaiting()));
  await store.call(null, "reading the library", async (link, tokens) => (sent = tokens.project));
  assert.deepEqual([await loaded, sent], [["alpha"], "run.1"]);
});

test("while the page watches, the selected extension has its details, saved data and logs", async () => {
  const { store, marasi, client, view } = setup();
  marasi.documents.zeta = [[doc("d1", "notes", 1000), doc("d2", "marasi.settings", 40)], [doc("d3", "notes", 24)]];
  marasi.logs.zeta = [line(1)];
  await store.load();
  store.select("zeta");
  assert.ok(!client.calls.some((c) => c.path.startsWith("/rigs/")), "nothing is read for a page that isn't open");
  const stop = store.watch();
  await settled();
  assert.equal(view().selected.manifest.settings[0].key, "colour");
  assert.deepEqual(view().selected.settings, { colour: 3, header: "Authorization" });
  assert.deepEqual(view().selected.saved, { documents: 2, bytes: 1024, settings: true });
  assert.deepEqual(texts(view()), ["line 1"]);

  store.select("alpha");
  assert.deepEqual([view().selected.manifest, view().selected.saved, view().selected.logs], [undefined, null, null]);
  await settled();
  assert.deepEqual(texts(view()), []);
  stop();
});

test("logs are the stored lines, then live ones, each once, and are read again after missed ones", async () => {
  const { store, marasi, routes, view } = setup();
  marasi.logs.alpha = [line(1), line(2)];
  await store.load();
  store.watch();
  await settled();
  // Line 2's event was still on its way when the stored lines were read.
  store.onLogs([{ id: "alpha", ...line(2) }, { id: "zeta", ...line(3, "another extension's") }, { id: "alpha", ...line(4) }]);
  assert.deepEqual(texts(view()), ["line 1", "line 2", "line 4"]);

  // A line that arrives during a read stays after the stored ones.
  marasi.logs.alpha = [1, 2, 4, 5].map((n) => line(n));
  const read = held(routes["GET /rigs/alpha/logs"]);
  routes["GET /rigs/alpha/logs"] = read.route;
  const reading = store.readLogs();
  await settled();
  store.onLogs([{ id: "alpha", ...line(5) }, { id: "alpha", ...line(6) }]);
  read.release();
  await reading;
  assert.deepEqual(texts(view()), ["line 1", "line 2", "line 4", "line 5", "line 6"]);

  store.onLogs(Array.from({ length: 600 }, (_, i) => ({ id: "alpha", ...line(100 + i) })));
  assert.equal(view().selected.logs.length, 500);
  assert.equal(view().selected.logs.at(-1).text, "line 699");
});

timed("a changed document of the selected extension reads its settings and saved data again, once for a burst", async () => {
  const { store, marasi, client, view } = setup();
  await store.load();
  store.watch();
  await settled();
  marasi.settings = { colour: 5 };
  marasi.documents.alpha = [[doc("d1", "marasi.settings", 12)]];
  const before = client.calls.length;
  store.onDocument({ owner_type: "rig", owner_id: "zeta" });
  store.onDocument({ owner_type: "client", owner_id: "alpha" });
  for (let i = 0; i < 5; i++) store.onDocument({ owner_type: "rig", owner_id: "alpha" });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.deepEqual(
    client.calls.slice(before).map((c) => c.path).filter((path) => !path.startsWith("/rigs/library/")).sort(),
    ["/documents/rig/alpha", "/documents/rig/alpha", "/rigs/alpha"],
  );
  assert.deepEqual(view().selected.settings, { colour: 5 });
  assert.deepEqual(view().selected.saved, { documents: 0, bytes: 0, settings: true });
});

// The store with `alpha` watched and read.
async function watching() {
  const app = setup();
  await app.store.load();
  app.store.watch();
  await settled();
  return app;
}
const settingsWrites = (client) => client.calls.filter((c) => c.path.startsWith("/documents/") && c.method !== "GET");

test("a changed setting is saved over the revision that was shown; one at its default is left out", async () => {
  const { store, client, view } = await watching();
  // The second is made before the first is answered, and keeps it.
  await Promise.all([store.saveSetting("alpha", "colour", 5), store.saveSetting("alpha", "header", "X-Api-Key")]);
  assert.deepEqual(view().selected.settings, { colour: 5, header: "X-Api-Key" });
  await store.saveSetting("alpha", "colour", 3);
  assert.deepEqual(view().selected.settings, { colour: 3, header: "X-Api-Key" });
  assert.deepEqual(
    settingsWrites(client).map((c) => [c.method, c.body.body, c.headers["If-Match"]]),
    [
      ["POST", { colour: 5 }, undefined],
      ["PUT", { colour: 5, header: "X-Api-Key" }, '"1"'],
      ["PUT", { header: "X-Api-Key" }, '"2"'],
    ],
  );
  assert.deepEqual(settingsWrites(client)[0].headers, { "X-Marasi-Project-Token": "run.1", "X-Marasi-Rig-Token": "token-alpha" });
});

test("a setting another client changed or cleared meanwhile isn't overwritten: its value is read again", async () => {
  const { store, marasi, view } = await watching();
  // Another client saves the first settings.
  marasi.settings = { colour: 7, header: "Authorization" };
  marasi.settingsDoc = { id: "s1", kind: "marasi.settings", body_size: 2, revision: 1 };
  await assert.rejects(store.saveSetting("alpha", "colour", 5), { code: "revision_conflict" });
  assert.equal(view().selected.settings.colour, 7);

  marasi.settings = { colour: 8, header: "Authorization" };
  marasi.settingsDoc.revision = 2;
  await assert.rejects(store.saveSetting("alpha", "colour", 5), { code: "revision_conflict" });
  assert.equal(view().selected.settings.colour, 8);

  // Its Document is gone, the extension isn't.
  marasi.settings = { colour: 3, header: "Authorization" };
  marasi.settingsDoc = null;
  await assert.rejects(store.saveSetting("alpha", "colour", 5), { code: "revision_conflict" });
  assert.equal(view().selected.settings.colour, 3);
  await store.saveSetting("alpha", "colour", 5);
  assert.equal(view().selected.settings.colour, 5);
});

test("a setting that waits for another's answer isn't saved to the next project", async () => {
  const { store, client, routes } = await watching();
  const post = held(routes["POST /documents/rig/alpha"]);
  routes["POST /documents/rig/alpha"] = post.route;
  const saves = [store.saveSetting("alpha", "colour", 5), store.saveSetting("alpha", "colour", 6)].map((save) => assert.rejects(save, isSuperseded));
  await settled();
  store.clear();
  await store.load();
  post.release();
  await Promise.all(saves);
  assert.equal(settingsWrites(client).length, 1);
});

test("an extension knows which of its keys are saved, never their values", async () => {
  const { store, marasi, routes, view } = await watching();
  assert.deepEqual(view().selected.savedKeys, []);
  await store.saveKey("alpha", "API_KEY", "s3cret");
  assert.equal(marasi.secrets.API_KEY, "s3cret");
  assert.deepEqual(view().selected.savedKeys, ["API_KEY"]);
  assert.ok(!JSON.stringify(view()).includes("s3cret"));
  // The prompt gets them with the answer to an install, and does without them.
  routes["POST /rigs"] = () => ({ ...summary("alpha", { status: "untrusted" }), manifest: manifest("alpha") });
  assert.deepEqual((await store.install({ bytes: new Uint8Array() })).savedKeys, ["API_KEY"]);
  routes["GET /rigs/library/acme/alpha/secrets"] = refusal(500, "internal_server_error");
  const { error } = console;
  console.error = () => {};
  try {
    assert.equal((await store.install({ bytes: new Uint8Array() })).savedKeys, null);
    await settled();
  } finally {
    console.error = error;
  }
});

test("a new version shows none of the last one's details, and keeps what is saved while they are read", async () => {
  const { store, marasi, routes, view } = await watching();
  const details = held(routes["GET /rigs/alpha"]);
  routes["GET /rigs/alpha"] = details.route;
  marasi.extensions[1] = summary("alpha", { version: "2.0.0", digest: "sha256:new", rig_token: "token-new" });
  store.onChanged(marasi.extensions[1]);
  await settled();
  // Its actions, settings and routes would run with the new version's token.
  assert.deepEqual([view().selected.version, view().selected.manifest], ["2.0.0", undefined]);

  // Saving a key takes over from the read that is out, and reads them again.
  await store.saveKey("alpha", "API_KEY", "s3cret");
  details.release();
  await settled();
  assert.deepEqual([view().selected.manifest?.id, view().selected.savedKeys], ["acme/alpha", ["API_KEY"]]);
});

test("a resync reads everything again and keeps the selection and the tab", async () => {
  const { store, marasi, view } = setup();
  await store.load();
  store.select("zeta");
  store.setTab("logs");
  store.watch();
  await settled();
  marasi.extensions[0].version = "9.0.0";
  marasi.logs.zeta = [line(7)];
  await store.resync();
  assert.equal(view().selected.name, "zeta");
  assert.equal(view().selected.version, "9.0.0");
  assert.equal(view().tab, "logs");
  assert.deepEqual(texts(view()), ["line 7"]);
});

test("a project or connection switch leaves nothing behind", async () => {
  const { store, marasi, routes, client, view } = setup();
  const empty = view();
  marasi.logs.alpha = [line(1)];
  await store.load();
  store.setTab("logs");
  const stop = store.watch();
  await settled();
  stop();

  // The answers of a read, a write and a log read land after the switch.
  const list = held(routes["GET /rigs"]);
  const enable = held(routes["POST /rigs/alpha/enable"]);
  Object.assign(routes, { "GET /rigs": list.route, "POST /rigs/alpha/enable": enable.route });
  const late = [store.resync(), store.setEnabled("alpha", false)];
  late[1].catch(() => {});
  await settled();
  store.clear();
  list.release();
  enable.release();
  await late[0];
  await assert.rejects(late[1], isSuperseded);
  assert.deepEqual(view(), empty);

  // A write whose connection the app has left goes nowhere.
  await store.load();
  const link = client.bind;
  client.bind = () => {
    const bound = link.call(client);
    client.leave();
    return bound;
  };
  const sent = client.calls.length;
  await assert.rejects(store.setEnabled("alpha", true), isSuperseded);
  assert.equal(client.calls.length, sent);
});

test("an extension's own file is read as text, by its path in the manifest, with both tokens", async () => {
  const { store, client, routes } = setup();
  await store.load();
  routes["GET /rigs/alpha/assets/web/my%20page.html"] = () => new TextEncoder().encode("<b>é</b>");
  assert.equal(await store.asset("alpha", "assets/web/my page.html"), "<b>é</b>");
  assert.deepEqual(client.calls.at(-1).headers, { "X-Marasi-Project-Token": "run.1", "X-Marasi-Rig-Token": "token-alpha" });
});

test("rig.secret events reread only the watched rig's saved keys and ignore own saveKey echoes", async () => {
  const { store, marasi, client, view } = await watching();
  assert.deepEqual(view().selected.savedKeys, []);

  // Another client sets API_KEY: only GET /rigs/library/acme/alpha/secrets runs.
  marasi.secrets.API_KEY = "from-other";
  const beforeSet = client.calls.length;
  await store.onSecretChanged({ package_id: "acme/alpha", key: "API_KEY" });
  assert.deepEqual(
    client.calls.slice(beforeSet).map((c) => `${c.method} ${c.path}`),
    ["GET /rigs/library/acme/alpha/secrets"],
  );
  assert.deepEqual(view().selected.savedKeys, ["API_KEY"]);

  // Another client removes API_KEY: savedKeys updates to empty.
  delete marasi.secrets.API_KEY;
  await store.onSecretChanged({ package_id: "acme/alpha", key: "API_KEY" });
  assert.deepEqual(view().selected.savedKeys, []);

  // Secret change for an unwatched package does nothing.
  const beforeOther = client.calls.length;
  await store.onSecretChanged({ package_id: "acme/zeta", key: "API_KEY" });
  assert.equal(client.calls.length, beforeOther);

  // Own saveKey suppresses its own SSE echo with zero extra GETs.
  const beforeOwn = client.calls.length;
  await store.saveKey("alpha", "API_KEY", "s3cret");
  await store.onSecretChanged({ package_id: "acme/alpha", key: "API_KEY" });
  assert.deepEqual(
    client.calls.slice(beforeOwn).map((c) => `${c.method} ${c.path}`),
    ["PUT /rigs/library/acme/alpha/secrets/API_KEY"],
  );
  assert.deepEqual(view().selected.savedKeys, ["API_KEY"]);
});
