import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { SEEDED_HIDDEN_HEADERS } from "../lib/hiddenHeadersRules.js";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { createHiddenHeadersApi } from "./hiddenHeadersApi.js";
import { HIDDEN_HEADERS_KEY, createHiddenHeadersStore } from "./createHiddenHeadersStore.js";

function setup({ initialApp = null, initialProject = null } = {}) {
  let appCfg = initialApp ?? { Enabled: true, Headers: [...SEEDED_HIDDEN_HEADERS] };
  const clientSettings = new Map();
  if (initialProject !== null) {
    clientSettings.set(HIDDEN_HEADERS_KEY, { key: HIDDEN_HEADERS_KEY, value: initialProject });
  }
  const settingRoute = `/client-settings/marasi-app/${HIDDEN_HEADERS_KEY}`;

  const client = fakeServiceClient({
    [`GET ${settingRoute}`]: () => {
      const found = clientSettings.get(HIDDEN_HEADERS_KEY);
      if (!found) return { status: 404, body: { error: "not_found" } };
      return found;
    },
    [`PUT ${settingRoute}`]: (_query, body) => {
      clientSettings.set(HIDDEN_HEADERS_KEY, { key: HIDDEN_HEADERS_KEY, value: body.value });
      return { key: HIDDEN_HEADERS_KEY, value: body.value };
    },
    [`DELETE ${settingRoute}`]: () => {
      clientSettings.delete(HIDDEN_HEADERS_KEY);
      return {};
    },
  });

  const appConfig = {
    getAppConfig: async () => ({ Enabled: appCfg.Enabled, Headers: [...appCfg.Headers] }),
    setEnabled: async (on) => {
      appCfg = { ...appCfg, Enabled: on };
      return { Enabled: appCfg.Enabled, Headers: [...appCfg.Headers] };
    },
    saveDefaultHeaders: async (headers) => {
      appCfg = { ...appCfg, Headers: [...headers] };
      return { Enabled: appCfg.Enabled, Headers: [...appCfg.Headers] };
    },
    resetDefaultHeaders: async () => {
      appCfg = { ...appCfg, Headers: [...SEEDED_HIDDEN_HEADERS] };
      return { Enabled: appCfg.Enabled, Headers: [...appCfg.Headers] };
    },
  };

  const store = createHiddenHeadersStore(createHiddenHeadersApi(client, appConfig));
  return { store, client, clientSettings, getAppCfg: () => appCfg };
}

test("follows app default until project overrides, and resets back cleanly", async () => {
  const { store, clientSettings } = setup({
    initialApp: { Enabled: true, Headers: ["etag", "date"] },
  });
  await store.readApp();
  await store.loadProject();

  assert.equal(get(store.hasProjectOverride), false);
  assert.deepEqual(get(store.effectiveHeaders), ["etag", "date"]);

  await store.saveProject(["etag", "x-corp-*"]);
  assert.equal(get(store.hasProjectOverride), true);
  assert.deepEqual(get(store.effectiveHeaders), ["etag", "x-corp-*"]);
  assert.deepEqual(clientSettings.get(HIDDEN_HEADERS_KEY)?.value, ["etag", "x-corp-*"]);

  await store.resetProject();
  assert.equal(get(store.hasProjectOverride), false);
  assert.deepEqual(get(store.effectiveHeaders), ["etag", "date"]);
  assert.equal(clientSettings.has(HIDDEN_HEADERS_KEY), false);
});

test("resync keeps the compiled matcher reference identical when rules did not change", async () => {
  const { store } = setup({
    initialApp: { Enabled: true, Headers: ["etag", "date"] },
    initialProject: ["etag", "x-trace-*"],
  });
  await store.readApp();
  await store.loadProject();

  const before = get(store.editorState);
  await store.resync();
  const after = get(store.editorState);

  assert.equal(after, before, "unchanged resync must preserve editorState reference");
  assert.equal(after.matcher, before.matcher, "unchanged resync must preserve compiled matcher");
});

test("hideHeader adds to the project override with working undo and enables hiding if it was off", async () => {
  const { store, clientSettings } = setup({
    initialApp: { Enabled: false, Headers: ["etag"] },
  });
  await store.readApp();
  await store.loadProject();

  const res = await store.hideHeader("X-Noise-Id:");
  assert.equal(res.rule, "x-noise-id");
  assert.equal(res.scope, "project");
  assert.equal(get(store.enabled), true);
  assert.equal(get(store.hasProjectOverride), true);
  assert.deepEqual(get(store.effectiveHeaders), ["etag", "x-noise-id"]);

  await res.undo();
  assert.equal(get(store.enabled), false);
  assert.equal(get(store.hasProjectOverride), false);
  assert.equal(clientSettings.has(HIDDEN_HEADERS_KEY), false);
});

test("toggleEnabled rolls back on persistence failure", async () => {
  const store = createHiddenHeadersStore({
    getAppConfig: async () => ({ Enabled: true, Headers: ["etag"] }),
    setEnabled: async () => {
      throw new Error("disk full");
    },
    saveDefaultHeaders: async () => ({ Enabled: true, Headers: [] }),
    resetDefaultHeaders: async () => ({ Enabled: true, Headers: [] }),
    getClientSetting: async () => null,
    setClientSetting: async () => {},
    deleteClientSetting: async () => {},
  });
  await store.readApp();
  await assert.rejects(() => store.toggleEnabled(), /disk full/);
  assert.equal(get(store.enabled), true);
});

test("hideHeader undo after a project switch is a no-op and leaves the next project's hidden headers intact", async () => {
  let activeProject = "A";
  const projects = {
    A: null,
    B: ["b-own"],
  };
  let appCfg = { Enabled: false, Headers: ["etag"] };
  let live = true;
  const store = createHiddenHeadersStore({
    bind: () => ({ live: () => live }),
    getAppConfig: async () => ({ Enabled: appCfg.Enabled, Headers: [...appCfg.Headers] }),
    setEnabled: async (on) => {
      appCfg = { ...appCfg, Enabled: on };
      return { Enabled: appCfg.Enabled, Headers: [...appCfg.Headers] };
    },
    saveDefaultHeaders: async (headers) => {
      appCfg = { ...appCfg, Headers: [...headers] };
      return { Enabled: appCfg.Enabled, Headers: [...appCfg.Headers] };
    },
    resetDefaultHeaders: async () => ({ Enabled: appCfg.Enabled, Headers: [...SEEDED_HIDDEN_HEADERS] }),
    getClientSetting: async () =>
      projects[activeProject] ? { key: HIDDEN_HEADERS_KEY, value: [...projects[activeProject]] } : null,
    setClientSetting: async (_key, value) => {
      projects[activeProject] = [...value];
    },
    deleteClientSetting: async () => {
      projects[activeProject] = null;
    },
  });

  await store.readApp();
  await store.loadProject();
  const res = await store.hideHeader("x-a");
  assert.deepEqual(projects.A, ["etag", "x-a"]);
  assert.equal(get(store.enabled), true);

  // Switch to project B while the Undo toast is still open.
  store.clear();
  activeProject = "B";
  await store.loadProject();
  assert.equal(get(store.hasProjectOverride), true);
  assert.deepEqual(get(store.effectiveHeaders), ["b-own"]);

  // Clicking Undo from project A's toast must not overwrite or delete project B's override.
  await res.undo();
  assert.deepEqual(projects.B, ["b-own"]);
  assert.equal(get(store.hasProjectOverride), true);
  assert.deepEqual(get(store.effectiveHeaders), ["b-own"]);
  assert.equal(get(store.enabled), true);

  // Also test connection switch without clear(): stale bound link makes undo a no-op.
  const resB = await store.hideHeader("x-b");
  assert.deepEqual(projects.B, ["b-own", "x-b"]);
  live = false;
  await resB.undo();
  assert.deepEqual(projects.B, ["b-own", "x-b"]);
});

test("a failed project read on resync keeps the loaded project list instead of overwriting it", async () => {
  let failRead = false;
  let stored = ["b-own"];
  const store = createHiddenHeadersStore({
    getAppConfig: async () => ({ Enabled: true, Headers: ["etag"] }),
    setEnabled: async (on) => ({ Enabled: on, Headers: ["etag"] }),
    saveDefaultHeaders: async (h) => ({ Enabled: true, Headers: h }),
    resetDefaultHeaders: async () => ({ Enabled: true, Headers: ["etag"] }),
    getClientSetting: async () => {
      if (failRead) throw new Error("network error");
      return { key: HIDDEN_HEADERS_KEY, value: stored };
    },
    setClientSetting: async (_k, v) => {
      stored = v;
    },
    deleteClientSetting: async () => {
      stored = null;
    },
  });
  await store.readApp();
  await store.loadProject();
  assert.deepEqual(get(store.effectiveHeaders), ["b-own"]);

  failRead = true;
  await store.resync();
  assert.deepEqual(get(store.effectiveHeaders), ["b-own"]);
  assert.equal(get(store.hasProjectOverride), true);

  await store.hideHeader("x-a");
  assert.deepEqual(stored, ["b-own", "x-a"]);
});

test("a failed initial project read refuses hideHeader for the project rather than overwriting", async () => {
  let wrote = false;
  const store = createHiddenHeadersStore({
    getAppConfig: async () => ({ Enabled: true, Headers: ["etag"] }),
    setEnabled: async (on) => ({ Enabled: on, Headers: ["etag"] }),
    saveDefaultHeaders: async (h) => {
      wrote = true;
      return { Enabled: true, Headers: h };
    },
    resetDefaultHeaders: async () => ({ Enabled: true, Headers: ["etag"] }),
    getClientSetting: async () => {
      throw new Error("500");
    },
    setClientSetting: async () => {
      wrote = true;
    },
    deleteClientSetting: async () => {},
  });
  await store.readApp();
  await store.loadProject();
  await assert.rejects(() => store.hideHeader("x-a"), /Could not read this project's hidden headers/);
  assert.equal(wrote, false);
});

test("client_setting events update project hidden headers live and ignore own write echoes", async () => {
  const { store, client, clientSettings } = setup({
    initialApp: { Enabled: true, Headers: ["etag"] },
  });
  await store.readApp();
  await store.loadProject();

  // Another client writes editor.hidden_headers.
  clientSettings.set(HIDDEN_HEADERS_KEY, { key: HIDDEN_HEADERS_KEY, value: ["x-other"] });
  const before = client.calls.length;
  await store.onSettingUpdated({ client: "marasi-app", key: HIDDEN_HEADERS_KEY });
  assert.equal(client.calls.length - before, 1);
  assert.deepEqual(get(store.effectiveHeaders), ["x-other"]);

  // Another client deletes editor.hidden_headers: reverts to app default without GET.
  clientSettings.delete(HIDDEN_HEADERS_KEY);
  const beforeDel = client.calls.length;
  store.onSettingDeleted({ client: "marasi-app", key: HIDDEN_HEADERS_KEY });
  assert.equal(client.calls.length, beforeDel);
  assert.deepEqual(get(store.effectiveHeaders), ["etag"]);

  // Own write echoes are ignored with zero extra GETs.
  await store.saveProject(["x-mine"]);
  const afterOwnPut = client.calls.length;
  await store.onSettingUpdated({ client: "marasi-app", key: HIDDEN_HEADERS_KEY });
  assert.equal(client.calls.length, afterOwnPut);

  await store.resetProject();
  const afterOwnDel = client.calls.length;
  store.onSettingDeleted({ client: "marasi-app", key: HIDDEN_HEADERS_KEY });
  assert.equal(client.calls.length, afterOwnDel);
});
