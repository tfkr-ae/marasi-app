// End-to-end startup & resync tests for GET /project/bootstrap?client=marasi-app
// over the real service client, clientSettingsApi, projectData registry, and
// real Home + shell stores: proves single-call hydration with zero duplicate
// startup reads, 404 fallback to granular endpoints, deferred off-screen stores,
// gap-free last_event_id handoff, resync in place, and switch superseding.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { createServiceClient } from "../lib/service/client.js";
import { createProjectData } from "./projectData.js";
import { createProjectLoader } from "./projectBootstrap.js";
import { createClientSettings } from "./clientSettingsApi.js";
import { createHomeApi } from "./homeApi.js";
import { createHomeStore } from "./createHomeStore.js";
import { createScopeApi } from "./scopeApi.js";
import { createScopeStore } from "./createScopeStore.js";
import { createCheckpointApi } from "./checkpointApi.js";
import { createCheckpointStore } from "./createCheckpointStore.js";
import { createExtensionsApi } from "./extensionsApi.js";
import { createExtensionsStore } from "./createExtensionsStore.js";
import { createExtensionNames } from "./createExtensionNames.js";
import { createWorkshopApi } from "./workshopApi.js";
import { createWorkshopStore } from "./createWorkshopStore.js";
import { createJobsApi } from "./jobsApi.js";
import { createJobsStore } from "./createJobsStore.js";
import { createArmoryApi } from "./armoryApi.js";
import { createArmoryStore } from "./createArmoryStore.js";

function sampleBootstrap(overrides = {}) {
  return {
    last_event_id: "run-9.17",
    service: {
      status: "running",
      version: "31.12.2026",
      api: 1,
      instance: "default",
      project: "/p/acme.marasi",
      proxy_listener: "127.0.0.1:8080",
      run_id: "run-9",
      project_token: "tok-acme",
      open_websockets: 0,
    },
    listener: { status: "active", proxy_listener: "127.0.0.1:8080" },
    dashboard: {
      pairs: 42,
      notes: 5,
      launchpads: 3,
      intercepted: 2,
      intercepted_count: { complete: true },
      project_bytes: 16384,
    },
    status_codes: {
      items: [
        { value: "200", count: 30 },
        { value: "404", count: 10 },
        { value: "500", count: 2 },
      ],
      as_of: "2026-12-31T10:00:00Z",
    },
    scope: {
      enabled: true,
      default: "out",
      rules: [
        { id: "r1", action: "include", host: "example.com", enabled: true, owner: "project" },
        { id: "r2", action: "exclude", host: "ads.example.com", enabled: true, owner: "project" },
      ],
    },
    checkpoint: {
      items: [
        {
          id: "cp-1",
          type: "request",
          intercepted_at: "2026-12-31T10:00:00Z",
          raw: btoa("GET /held HTTP/1.1\r\nHost: example.com\r\n\r\n"),
        },
      ],
      intercept: true,
      stream_intercept: true,
      websocket_intercept: true,
    },
    rigs: {
      items: [
        {
          id: "rig-1",
          name: "Auth Helper",
          package_id: "ae.tfkr.auth",
          version: "1.0.0",
          status: "enabled",
          enabled: true,
          rig_token: "rt-1",
        },
      ],
    },
    workshop_hook: {
      status: "attached",
      snippet_id: "snip-1",
      snippet_name: "JWT Decoder",
      scope: "project",
      hooks: ["request"],
    },
    jobs: {
      items: [
        { name: "traffic_index", complete: true, done: 42, total: 42 },
        { name: "status_code_count", complete: true, done: 42, total: 42 },
      ],
    },
    active_armory_runs: {
      items: [
        {
          id: "run-a1",
          template_id: "tpl-1",
          status: "in_progress",
          attack_type: "harpoon",
          max_concurrent: 4,
          created_at: "2026-12-31T10:00:00Z",
          progress: { entries: 10, failed_attempts: 0 },
        },
      ],
    },
    client_settings: {
      items: [
        { key: "editor.hidden_headers", value: ["x-trace-id"] },
        { key: "ledger.highlight.1", value: "Auth" },
      ],
    },
    ...overrides,
  };
}

function makeHarness({ routes = {} } = {}) {
  const requests = [];
  const streams = [];
  const fetch = async (rawUrl, init = {}) => {
    const url = new URL(String(rawUrl));
    const method = init.method ?? "GET";
    const key = `${method} ${url.pathname}`;
    requests.push({ method, path: url.pathname, query: url.search });
    const handler = routes[key];
    if (!handler) {
      return new Response(JSON.stringify({ error: "not_found", message: `no route for ${key}` }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }
    const result = await handler(url);
    const status = result?.__status ?? 200;
    const body = result?.__status ? result.body : result;
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
  class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.lastEventId = "";
      this.listeners = new Map();
      streams.push(this);
    }
    addEventListener(name, fn) {
      this.listeners.set(name, fn);
    }
    close() {
      this.closed = true;
    }
  }

  const client = createServiceClient({ fetch, EventSource: FakeEventSource });
  client.use({ url: "http://127.0.0.1:9000", password: "pw" });

  const data = createProjectData();
  const interceptFlag = writable(false);
  let wsIntercept = false;
  let loadedSettings = null;
  const deferredCalls = [];

  const homeStore = createHomeStore(createHomeApi(client));
  homeStore.setActive(false);
  const extensionNames = createExtensionNames(client);
  const scopeStore = createScopeStore(createScopeApi(client), { extensionNames });
  const checkpointStore = createCheckpointStore(createCheckpointApi(client), { interceptFlag });
  const extensionsStore = createExtensionsStore(createExtensionsApi(client));
  const workshopStore = createWorkshopStore(createWorkshopApi(client));
  const jobsStore = createJobsStore(createJobsApi(client), {
    timer: { schedule: () => 1, cancel: () => {} },
  });
  const armoryStore = createArmoryStore(createArmoryApi(client));

  data.register("home", {
    signal: "logs",
    clear: homeStore.clear,
    hydrate: homeStore.hydrate,
    load: homeStore.populate,
    resync: homeStore.resync,
  });
  data.register("extensions", {
    signal: "extensions",
    clear: extensionNames.clear,
    hydrate: (b) => extensionNames.hydrate(b.rigs),
    load: extensionNames.load,
  });
  data.register("scope", {
    signal: "scope",
    clear: scopeStore.clear,
    hydrate: (b) => scopeStore.hydrate(b.scope),
    load: scopeStore.load,
    resync: scopeStore.resync,
  });
  data.register("checkpoint", {
    signal: "checkpoint",
    clear: () => {
      checkpointStore.clear();
      interceptFlag.set(false);
    },
    hydrate: (b) => checkpointStore.hydrate(b.checkpoint),
    load: checkpointStore.populate,
    resync: checkpointStore.resync,
  });
  data.register("checkpointRules", {
    signal: "checkpoint",
    clear: () => {},
    load: async () => deferredCalls.push("checkpointRules"),
    defer: "demand",
  });
  data.register("websocket", {
    clear: () => (wsIntercept = false),
    hydrate: (b) => (wsIntercept = b?.checkpoint?.websocket_intercept === true),
    load: async () => {
      const cp = await client.get("/checkpoint");
      wsIntercept = cp.websocket_intercept === true;
    },
  });
  data.register("installedExtensions", {
    signal: "extension-list",
    clear: extensionsStore.clear,
    hydrate: (b, opts) => extensionsStore.hydrate({ service: b.service, rigs: b.rigs }, opts),
    load: extensionsStore.load,
    resync: extensionsStore.resync,
  });
  data.register("workshop", {
    clear: workshopStore.clear,
    hydrate: (b, opts) => workshopStore.hydrate({ service: b.service, hook: b.workshop_hook }, opts),
    load: workshopStore.load,
    resync: workshopStore.resync,
  });
  data.register("jobs", {
    clear: jobsStore.clear,
    hydrate: (b) => jobsStore.hydrate(b.jobs),
    load: jobsStore.refresh,
  });
  data.register("armory", {
    signal: "armory",
    clear: armoryStore.clear,
    hydrate: (b) => armoryStore.hydrateActiveRuns(b.active_armory_runs),
    load: armoryStore.populate,
    deferredLoad: armoryStore.loadDeferred,
    resync: armoryStore.resync,
    defer: "demand",
  });
  data.register("clientSettingsConsumer", {
    clear: () => (loadedSettings = null),
    load: async () => {
      const cs = createClientSettings(client);
      loadedSettings = {
        hidden: (await cs.get("editor.hidden_headers"))?.value ?? null,
        highlights: await cs.list("ledger.highlight."),
      };
    },
  });
  data.register("logbook", {
    clear: () => {},
    load: async () => deferredCalls.push("logbook"),
    resync: async () => deferredCalls.push("logbook.resync"),
    defer: "background",
  });
  data.register("serviceLog", {
    clear: () => {},
    load: async () => deferredCalls.push("serviceLog"),
    resync: async () => deferredCalls.push("serviceLog.resync"),
    defer: "background",
  });
  data.register("ledger", {
    clear: () => {},
    load: async () => deferredCalls.push("ledger"),
    resync: async () => deferredCalls.push("ledger.resync"),
    defer: "demand",
  });
  data.register("launchpad", {
    clear: () => {},
    load: async () => deferredCalls.push("launchpad"),
    resync: async () => deferredCalls.push("launchpad.resync"),
    defer: "demand",
  });

  const backgroundQueue = [];
  const loader = createProjectLoader({
    client,
    projectData: data,
    scheduleBackground: (fn) => backgroundQueue.push(fn),
  });

  return {
    client,
    data,
    loader,
    requests,
    streams,
    deferredCalls,
    backgroundQueue,
    stores: {
      homeStore,
      extensionNames,
      scopeStore,
      checkpointStore,
      interceptFlag,
      extensionsStore,
      workshopStore,
      jobsStore,
      armoryStore,
      wsIntercept: () => wsIntercept,
      loadedSettings: () => loadedSettings,
    },
  };
}

test("bootstrap hydrates Home, shell stores, and client settings in one GET with zero duplicate startup reads", async () => {
  const boot = sampleBootstrap();
  const h = makeHarness({
    routes: {
      "GET /project/bootstrap": () => boot,
      "GET /armory/template": () => ({ items: [{ id: "tpl-1", name: "Fuzz" }] }),
      "GET /armory/template/tpl-1": () => ({ id: "tpl-1", name: "Fuzz", raw_template: "GET / HTTP/1.1" }),
      "GET /wordlist": () => ({ items: [{ name: "common.txt", size: 100 }] }),
    },
  });

  const openedEvents = [];
  await h.loader.loadProject("/p/acme.marasi", () => {}, () => true, {
    openEvents: (opts) => {
      openedEvents.push(opts);
      h.client.openEvents({ resume: false, ...opts });
    },
  });

  // Exactly ONE HTTP call before Home paints: GET /project/bootstrap?client=marasi-app.
  assert.deepEqual(h.requests, [{ method: "GET", path: "/project/bootstrap", query: "?client=marasi-app" }]);

  // Gap-free last_event_id handoff to GET /events.
  assert.deepEqual(openedEvents, [{ lastEventId: "run-9.17" }]);
  assert.equal(new URL(h.streams[0].url).pathname, "/events");
  assert.equal(new URL(h.streams[0].url).searchParams.get("last_event_id"), "run-9.17");

  // Home + shell stores hydrated completely.
  const home = get(h.stores.homeStore);
  assert.equal(home.dashboard.requests, 42);
  assert.equal(home.dashboard.projectBytes, 16384);
  assert.deepEqual(home.statusClasses, { "2xx": 30, "3xx": 0, "4xx": 10, "5xx": 2 });
  assert.deepEqual(home.scope, { defaultPolicy: "out", includeCount: 1, excludeCount: 1 });
  assert.deepEqual(home.listener, { status: true, address: "127.0.0.1", port: "8080" });

  // Home's mount refreshDashboard({ ifStale: true }) skips duplicate reads because hydrated set populatedAt.
  await h.stores.homeStore.refreshDashboard({ ifStale: true });
  assert.equal(h.requests.length, 1);

  assert.equal(get(h.stores.scopeStore).rules.length, 2);
  assert.equal(get(h.stores.checkpointStore).items.length, 1);
  assert.equal(get(h.stores.checkpointStore).streamIntercept, true);
  assert.equal(get(h.stores.interceptFlag), true);
  assert.equal(h.stores.wsIntercept(), true);
  assert.equal(get(h.stores.extensionsStore).installed.length, 1);
  assert.equal(get(h.stores.extensionsStore).project.token, "tok-acme");
  assert.equal(get(h.stores.extensionNames).get("rig-1"), "Auth Helper");
  assert.equal(get(h.stores.workshopStore).hook.status, "attached");
  assert.equal(get(h.stores.workshopStore).project.token, "tok-acme");
  assert.equal(get(h.stores.jobsStore).jobs.length, 2);
  assert.deepEqual(Object.keys(get(h.stores.armoryStore).activeRuns), ["run-a1"]);
  assert.deepEqual(h.stores.loadedSettings().hidden, ["x-trace-id"]);
  assert.equal(h.stores.loadedSettings().highlights.length, 1);

  // Off-screen stores were NOT loaded before Home painted.
  assert.deepEqual(h.deferredCalls, []);
  assert.equal(get(h.stores.armoryStore).templates.length, 0);

  // Flushing background queue loads only defer: "background" stores (logbook, serviceLog).
  assert.equal(h.backgroundQueue.length, 1);
  h.backgroundQueue[0]();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(h.deferredCalls, ["logbook", "serviceLog"]);

  // Opening /armory later triggers deferredLoad (templates + wordlists) while keeping activeRuns.
  await h.data.ensureLoaded("armory");
  assert.equal(get(h.stores.armoryStore).templates.length, 1);
  assert.equal(get(h.stores.armoryStore).wordlists.length, 1);
  assert.deepEqual(Object.keys(get(h.stores.armoryStore).activeRuns), ["run-a1"]);
});

test("404 on GET /project/bootstrap falls back transparently to granular endpoints and opens fresh /events first", async () => {
  const boot = sampleBootstrap();
  const h = makeHarness({
    routes: {
      "GET /project/bootstrap": () => ({ __status: 404, body: { error: "not_found" } }),
      "GET /service/status": () => boot.service,
      "GET /listener/status": () => boot.listener,
      "GET /dashboard": () => boot.dashboard,
      "GET /traffic/count/by-field": () => boot.status_codes,
      "GET /scope": () => boot.scope,
      "GET /checkpoint": () => boot.checkpoint,
      "GET /rigs": () => boot.rigs,
      "GET /workshop/hook": () => boot.workshop_hook,
      "GET /jobs": () => boot.jobs,
      "GET /armory/template": () => ({ items: [] }),
      "GET /wordlist": () => ({ items: [] }),
      "GET /armory/run": () => boot.active_armory_runs,
      "GET /client-settings/marasi-app": () => boot.client_settings,
    },
  });

  const eventsOpened = [];
  await h.loader.loadProject("/p/acme.marasi", () => {}, () => true, {
    openEvents: (opts) => {
      eventsOpened.push({ opts, requestsSoFar: h.requests.length });
      h.client.openEvents({ resume: false, ...opts });
    },
  });

  // Fresh /events opened right after the 404, BEFORE granular reads started.
  assert.deepEqual(eventsOpened, [{ opts: { lastEventId: "" }, requestsSoFar: 1 }]);
  assert.equal(new URL(h.streams[0].url).pathname, "/events");
  assert.equal(new URL(h.streams[0].url).searchParams.get("last_event_id"), null);

  const paths = new Set(h.requests.map((r) => r.path));
  assert.ok(paths.has("/project/bootstrap"));
  assert.ok(paths.has("/dashboard"));
  assert.ok(paths.has("/scope"));
  assert.ok(paths.has("/checkpoint"));
  assert.ok(paths.has("/rigs"));
  assert.ok(paths.has("/client-settings/marasi-app"));

  assert.equal(get(h.stores.homeStore).dashboard.requests, 42);
  assert.equal(get(h.stores.scopeStore).rules.length, 2);
  assert.deepEqual(h.stores.loadedSettings().hidden, ["x-trace-id"]);
  assert.deepEqual(h.deferredCalls, ["checkpointRules", "logbook", "serviceLog", "ledger", "launchpad"]);
});

test("resyncProject uses bootstrap in place, skipping unvisited deferred stores and resyncing loaded ones", async () => {
  let pairs = 42;
  const h = makeHarness({
    routes: {
      "GET /project/bootstrap": () => sampleBootstrap({ dashboard: { pairs, notes: 5, launchpads: 3, intercepted: 2, intercepted_count: { complete: true }, project_bytes: 16384 } }),
    },
  });

  await h.loader.loadProject("/p/acme.marasi");
  await h.data.ensureLoaded("ledger");
  h.requests.length = 0;
  h.deferredCalls.length = 0;

  pairs = 99;
  const failures = await h.loader.resyncProject();
  assert.deepEqual(failures, []);
  assert.deepEqual(h.requests, [{ method: "GET", path: "/project/bootstrap", query: "?client=marasi-app" }]);
  assert.equal(get(h.stores.homeStore).dashboard.requests, 99);
  // Only the visited demand store (ledger) resynced; unvisited launchpad/checkpointRules stayed skipped.
  assert.deepEqual(h.deferredCalls, ["ledger.resync"]);
});

test("a non-404 bootstrap failure rejects loadProject so LOAD_FAILED/Continue/Switch still triggers", async () => {
  const h = makeHarness({
    routes: {
      "GET /project/bootstrap": () => ({ __status: 500, body: { error: "internal", message: "db locked" } }),
    },
  });

  await assert.rejects(h.loader.loadProject("/p/acme.marasi"), /db locked/);
  assert.equal(h.streams.length, 0);
});

test("superseded loadProject cancels hydration, event stream opening, and scheduled background loads", async () => {
  const gate = Promise.withResolvers();
  let live = true;
  const h = makeHarness({
    routes: {
      "GET /project/bootstrap": () => gate.promise,
    },
  });

  let opened = 0;
  const loading = h.loader.loadProject("/p/acme.marasi", () => {}, () => live, {
    openEvents: () => opened++,
  });
  live = false;
  gate.resolve(sampleBootstrap());
  await loading;

  assert.equal(opened, 0);
  assert.equal(get(h.stores.homeStore).dashboard, null);
  assert.equal(h.backgroundQueue.length, 0);
});
