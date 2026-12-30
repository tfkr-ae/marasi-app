// The Armory over the service: templates, runs, wordlists and run traffic,
// read through createArmoryApi (over a fake service client) and kept by
// createArmoryStore.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createArmoryApi } from "./armoryApi.js";
import { activeCountsOf, activeRunIdsOf, createArmoryStore } from "./createArmoryStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const T1 = "0190a000-0000-7000-8000-000000000001";
const T2 = "0190a000-0000-7000-8000-000000000002";

function run(id, templateId, status, extra = {}) {
  return {
    id,
    template_id: templateId,
    template_snapshot: "GET / HTTP/1.1",
    use_https: true,
    wordlists: ["words.txt"],
    status,
    attack_type: "harpoon",
    max_concurrent: 10,
    created_at: "2026-11-06T22:00:00+04:00",
    started_at: null,
    finished_at: null,
    ...extra,
  };
}

// GET /armory/run lists every template's runs, narrowed by ?status=; here
// it reads the per-template run routes, so a test changing those changes it.
function serviceRoutes() {
  const routes = {
  "GET /armory/template": {
    items: [
      { id: T2, name: "Second", description: "" },
      { id: T1, name: "First", description: "login" },
    ],
  },
  [`GET /armory/template/${T1}`]: { id: T1, name: "First", description: "login", raw_template: "POST /login HTTP/1.1" },
  [`GET /armory/template/${T2}`]: { id: T2, name: "Second", description: "", raw_template: "GET / HTTP/1.1" },
  [`GET /armory/template/${T1}/run`]: { items: [run("r1", T1, "complete"), run("r2", T1, "in_progress")] },
  [`GET /armory/template/${T2}/run`]: { items: [run("r3", T2, "in_progress"), run("r4", T2, "draft")] },
  "GET /wordlist": { items: [{ name: "words.txt", size: 120 }] },
  };
  routes["GET /armory/run"] = (query = {}) => {
    const runs = Object.entries(routes)
      .filter(([key]) => /^GET \/armory\/template\/[^/]+\/run$/.test(key))
      .flatMap(([, list]) => list.items);
    const statuses = query.status?.split(",");
    return { items: statuses ? runs.filter((r) => statuses.includes(r.status)) : runs };
  };
  return routes;
}

function setup(routes = serviceRoutes()) {
  const client = fakeServiceClient(routes);
  const store = createArmoryStore(createArmoryApi(client));
  return { client, store, routes };
}

test("populate reads every template with its raw text, sorted by id", async () => {
  const { store } = setup();
  await store.populate();
  assert.deepEqual(get(store).templates, [
    { ID: T1, Name: "First", Description: "login", RawTemplate: "POST /login HTTP/1.1", Framing: "" },
    { ID: T2, Name: "Second", Description: "", RawTemplate: "GET / HTTP/1.1", Framing: "" },
  ]);
});

test("populate reads the active runs, in progress or paused, across templates with one GET /armory/run", async () => {
  const routes = serviceRoutes();
  routes[`GET /armory/template/${T2}/run`].items.push(run("r6", T2, "paused"));
  const { store, client } = setup(routes);
  await store.populate();
  assert.deepEqual(activeRunIdsOf(get(store)).sort(), ["r2", "r3", "r6"]);
  const runReads = client.calls
    .filter(({ method, path }) => method === "GET" && /\/run$/.test(path))
    .map(({ method, path, query }) => [method, path, query]);
  assert.deepEqual(runReads, [["GET", "/armory/run", { status: "in_progress,paused" }]]);
});

test("the active runs count per template, for the rail and the template list", async () => {
  const routes = serviceRoutes();
  routes[`GET /armory/template/${T1}/run`].items.push(run("r5", T1, "in_progress"));
  const { store } = setup(routes);
  await store.populate();
  assert.deepEqual(activeCountsOf(get(store)), { total: 3, paused: 0, byTemplate: { [T1]: 2, [T2]: 1 }, pausedByTemplate: {} });
});

test("populate asks for the wordlists and active runs without waiting for the templates", async () => {
  const routes = serviceRoutes();
  const templates = routes["GET /armory/template"];
  let answer;
  routes["GET /armory/template"] = () => new Promise((resolve) => (answer = () => resolve(templates)));
  const { client, store } = setup(routes);

  const populating = store.populate();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(
    client.calls.map(({ method, path }) => `${method} ${path}`).sort(),
    ["GET /armory/run", "GET /armory/template", "GET /wordlist"],
  );

  answer();
  await populating;
  const state = get(store);
  assert.deepEqual(state.templates.map((t) => t.ID), [T1, T2]);
  assert.deepEqual(state.wordlists, [{ Name: "words.txt", Size: 120 }]);
  assert.deepEqual(activeCountsOf(state), { total: 2, paused: 0, byTemplate: { [T1]: 1, [T2]: 1 }, pausedByTemplate: {} });
});

test("a template made from a pair is the one Marasi builds from it, with its framing", async () => {
  const routes = serviceRoutes();
  const built = {
    id: "t9",
    name: "POST 127.0.0.1:50051 /grpc.testing.TestService/UnaryCall",
    description: "",
    raw_template: "POST /grpc.testing.TestService/UnaryCall HTTP/2\r\n\r\n--- message ---\n2:VARINT 4\n",
    framing: "grpc",
  };
  routes["POST /armory/template/from-pair/p1"] = built;
  const { store, client } = setup(routes);
  await store.populate();
  const template = await store.createTemplateFromRequest("p1");
  assert.deepEqual(
    client.calls.filter(({ method }) => method === "POST").map(({ method, path }) => `${method} ${path}`),
    ["POST /armory/template/from-pair/p1"],
  );
  assert.deepEqual(template, {
    ID: "t9",
    Name: "POST 127.0.0.1:50051 /grpc.testing.TestService/UnaryCall",
    Description: "",
    RawTemplate: "POST /grpc.testing.TestService/UnaryCall HTTP/2\r\n\r\n--- message ---\n2:VARINT 4\n",
    Framing: "grpc",
  });
  assert.ok(get(store).templates.some((t) => t.ID === "t9" && t.Framing === "grpc"));
});

// Traffic summaries as GET /traffic lists them.
function summary(n, { status = 200, run = "r2" } = {}) {
  return {
    id: `p${String(n).padStart(4, "0")}`,
    number: n,
    scheme: "https",
    method: "GET",
    host: "api.acme.test",
    path: `/${n}`,
    status: `${status} OK`,
    status_code: status,
    content_type: "text/html",
    length: "100",
    metadata: { armory_run_id: run },
    requested_at: "2026-11-06T22:00:00+04:00",
    responded_at: "2026-11-06T22:00:01+04:00",
    highlight: null,
    upstream_proxy: null,
  };
}

test("a run's traffic is the pairs its metadata names, oldest first, any content type", async () => {
  const routes = serviceRoutes();
  // Each page comes in reverse display order.
  routes["GET /traffic"] = () => ({ items: [summary(2), summary(1)], next_cursor: null, as_of: "p0002", index: { complete: true } });
  const { store, client } = setup(routes);
  await store.runTraffic.open("r2");
  const { query } = client.calls.find(({ method, path }) => method === "GET" && path === "/traffic");
  assert.equal(query.q, 'metadata.armory_run_id = "r2"');
  assert.equal(query.order_by, "requested_at");
  assert.equal(query.exclude, undefined);
  const rows = get(store.runTraffic).list.rows;
  assert.deepEqual(rows.map((r) => [r.ID, r.Number, r.StatusCode, r.Length]), [
    ["p0001", 1, 200, "100"],
    ["p0002", 2, 200, "100"],
  ]);
  assert.equal(get(store.runTraffic).list.asOf, "p0002");
});

test("a read over the service's page limit is split into pages under one as_of", async () => {
  const routes = serviceRoutes();
  const pages = [];
  routes["GET /traffic"] = (query) => {
    pages.push(query);
    const start = query.cursor ? Number(query.cursor) : 0;
    const items = Array.from({ length: query.limit }, (_, i) => summary(start + i + 1)).reverse();
    return { items, next_cursor: String(start + query.limit), as_of: "p9999", index: { complete: true } };
  };
  const api = createArmoryApi(fakeServiceClient(routes));
  const page = await api.QueryArmoryRunTraffic("r2", { Limit: 700 });
  assert.deepEqual(pages.map((q) => [q.limit, q.cursor, q.as_of]), [
    [500, undefined, undefined],
    [200, "500", "p9999"],
  ]);
  assert.equal(page.Items.length, 700);
  assert.equal(page.Items[0].Number, 1);
  assert.equal(page.Items[699].Number, 700);
  assert.equal(page.NextCursor, "700");
  assert.equal(page.AsOf, "p9999");
});

test("a group's rows narrow the run's query", async () => {
  const routes = serviceRoutes();
  routes["GET /traffic"] = () => ({ items: [], next_cursor: null, as_of: null, index: { complete: true } });
  const client = fakeServiceClient(routes);
  await createArmoryApi(client).QueryArmoryRunTraffic("r2", { Query: "status_code = 403", OrderBy: "length desc" });
  const { query } = client.calls.at(-1);
  assert.equal(query.q, 'metadata.armory_run_id = "r2" AND (status_code = 403)');
  assert.equal(query.order_by, "length desc");
});

test("filtered on grpc-status, a run's rows and counts are read under the filter, and rows carry their grpc-status", async () => {
  const routes = serviceRoutes();
  routes["GET /traffic/count/by-field"] = { items: [{ value: "200", count: 2 }], as_of: "p0006", index: { complete: true } };
  routes["GET /traffic"] = () => ({
    items: [{ ...summary(6), grpc_status: 3 }, { ...summary(2), grpc_status: 13 }],
    next_cursor: null,
    as_of: "p0006",
    index: { complete: true },
  });
  const { store, client } = setup(routes);
  await store.runTraffic.open("r2");
  await store.runTraffic.filterGrpcStatus("error");
  const { query: read } = client.calls.at(-1);
  assert.equal(read.q, 'metadata.armory_run_id = "r2" AND (grpc_status != 0)');
  assert.deepEqual(get(store.runTraffic).list.rows.map((r) => [r.Number, r.GrpcStatus]), [[2, 13], [6, 3]]);

  await store.runTraffic.selectAll();
  const { query: count } = client.calls.findLast(({ path }) => path === "/traffic/count/by-field");
  assert.deepEqual(count, { q: 'metadata.armory_run_id = "r2" AND (grpc_status != 0)', field: "status_code", as_of: "p0006" });
});

test("a pair that isn't gRPC has no grpc-status", async () => {
  const routes = serviceRoutes();
  routes["GET /traffic"] = () => ({ items: [summary(1)], next_cursor: null, as_of: "p0001", index: { complete: true } });
  const { store } = setup(routes);
  await store.runTraffic.open("r2");
  assert.equal(get(store.runTraffic).list.rows[0].GrpcStatus, null);
});

test("grouped by status, the run's pairs are counted by the service", async () => {
  const routes = serviceRoutes();
  routes["GET /traffic/count/by-field"] = { items: [{ value: "200", count: 7 }, { value: "403", count: 2 }], as_of: "p0009", index: { complete: true } };
  routes["GET /traffic"] = (query) => ({
    items: query.q.includes("403") ? [summary(9, { status: 403 })] : [summary(1)],
    next_cursor: null,
    as_of: query.as_of,
    index: { complete: true },
  });
  const { store, client } = setup(routes);
  await store.runTraffic.groupBy("status");
  await store.runTraffic.open("r2");
  const { query } = client.calls.find(({ path }) => path === "/traffic/count/by-field");
  assert.deepEqual(query, { q: 'metadata.armory_run_id = "r2"', field: "status_code", as_of: undefined });
  assert.deepEqual(get(store.runTraffic).grouping.counts, [
    { value: "200", count: 7 },
    { value: "403", count: 2 },
  ]);
  assert.equal(get(store.runTraffic).grouping.asOf, "p0009");
});

test("a run reads its template's framing and its progress", async () => {
  const routes = serviceRoutes();
  routes["GET /armory/run/r9"] = run("r9", T1, "complete", {
    template_framing: "grpc",
    progress: { entries: 6, failed_attempts: 1 },
  });
  const api = createArmoryApi(fakeServiceClient(routes));
  const read = await api.GetArmoryRun("r9");
  assert.equal(read.TemplateFraming, "grpc");
  assert.deepEqual(read.Progress, { FailedAttempts: 1 });
  routes["GET /armory/run/r1"] = run("r1", T1, "draft");
  const plain = await api.GetArmoryRun("r1");
  assert.equal(plain.TemplateFraming, "");
  assert.deepEqual(plain.Progress, { FailedAttempts: 0 });
});

const attempt = (id, runId, value, error) => ({
  id,
  run_id: runId,
  payloads: [{ position: 0, value }],
  error,
  created_at: "2026-11-24T06:42:09+04:00",
});

test("opening a run lists its failed attempts with their payloads and errors", async () => {
  const routes = serviceRoutes();
  routes["GET /traffic"] = () => ({ items: [], next_cursor: null, as_of: null, index: { complete: true } });
  routes["GET /armory/run/r2/failed-attempts"] = {
    items: [attempt("f1", "r2", "abc", 'message 1: line 12 column 12: bad number "abc"')],
  };
  const { store } = setup(routes);
  await store.runTraffic.open("r2");
  assert.deepEqual(get(store.runTraffic).failedAttempts, {
    loaded: true,
    failed: false,
    items: [
      {
        ID: "f1",
        Payloads: [{ Position: 0, Value: "abc" }],
        Error: 'message 1: line 12 column 12: bad number "abc"',
        CreatedAt: "2026-11-24T06:42:09+04:00",
      },
    ],
  });
});

test("a failed attempt event joins the open run's list, and another run's is left out", async () => {
  const routes = serviceRoutes();
  routes["GET /traffic"] = () => ({ items: [], next_cursor: null, as_of: null, index: { complete: true } });
  routes["GET /armory/run/r2/failed-attempts"] = { items: [] };
  const { store } = setup(routes);
  await store.runTraffic.open("r2");
  store.onFailedAttempt(attempt("f2", "r2", "x\\y", "message 1: bad"));
  store.onFailedAttempt(attempt("f3", "r9", "z", "message 1: bad"));
  assert.deepEqual(get(store.runTraffic).failedAttempts.items.map((a) => [a.ID, a.Payloads[0].Value]), [["f2", "x\\y"]]);
});

test("a failed attempt whose event beats the run's first read of them stays listed", async () => {
  const routes = serviceRoutes();
  routes["GET /traffic"] = () => ({ items: [], next_cursor: null, as_of: null, index: { complete: true } });
  let answer;
  routes["GET /armory/run/r2/failed-attempts"] = () => new Promise((resolve) => (answer = resolve));
  const { store } = setup(routes);
  const opening = store.runTraffic.open("r2");
  store.onFailedAttempt(attempt("f2", "r2", "abc", "message 1: bad"));
  answer({ items: [] });
  await opening;
  assert.deepEqual(get(store.runTraffic).failedAttempts.items.map((a) => a.ID), ["f2"]);
});

test("a run whose failed attempts can't be read still shows its traffic", async () => {
  const routes = serviceRoutes();
  routes["GET /traffic"] = () => ({ items: [summary(1)], next_cursor: null, as_of: "p0001", index: { complete: true } });
  const { store } = setup(routes);
  await store.runTraffic.open("r2");
  assert.equal(get(store.runTraffic).list.rows.length, 1);
  assert.equal(get(store.runTraffic).failedAttempts.failed, true);
});

test("a run event keeps its template's runs and the active runs current", async () => {
  const { store } = setup();
  await store.populate();
  await store.loadRuns(T1);
  store.onRun(run("r2", T1, "complete"));
  assert.equal(get(store).runsByTemplate[T1].find((r) => r.ID === "r2").Status, "complete");
  assert.deepEqual(activeRunIdsOf(get(store)), ["r3"]);
  store.onRun(run("r5", T1, "in_progress"));
  assert.deepEqual(get(store).runsByTemplate[T1].map((r) => r.ID), ["r1", "r2", "r5"]);
  assert.deepEqual(activeRunIdsOf(get(store)).sort(), ["r3", "r5"]);
});

test("a deleted run leaves its template's runs and the selection", async () => {
  const { store } = setup();
  await store.populate();
  await store.loadRuns(T1);
  store.selectRun(T1, "r1");
  store.onRunDeleted({ id: "r1" });
  assert.deepEqual(get(store).runsByTemplate[T1].map((r) => r.ID), ["r2"]);
  assert.equal(get(store).selectedRunByTemplate[T1], null);
});

test("template events add, change and remove templates", async () => {
  const { store } = setup();
  await store.populate();
  store.onTemplate({ id: "t3", name: "Third", description: "", raw_template: "GET /3 HTTP/1.1" });
  store.onTemplate({ id: T1, name: "Renamed", description: "login", raw_template: "POST /login HTTP/1.1" });
  store.onTemplateDeleted({ id: T2 });
  assert.deepEqual(get(store).templates.map((t) => [t.ID, t.Name]), [
    [T1, "Renamed"],
    ["t3", "Third"],
  ]);
});

test("wordlist events replace the wordlists", async () => {
  const { store } = setup();
  await store.populate();
  store.onWordlists({ items: [{ name: "a.txt", size: 1 }, { name: "words.txt", size: 120 }] });
  assert.deepEqual(get(store).wordlists.map((w) => w.Name), ["a.txt", "words.txt"]);
});

test("starting a run marks it running without polling", async () => {
  const routes = serviceRoutes();
  routes["POST /armory/run/r4/start"] = run("r4", T2, "in_progress");
  routes["GET /armory/run/r4"] = run("r4", T2, "in_progress");
  const { store } = setup(routes);
  await store.populate();
  await store.loadRuns(T2);
  const started = await store.startRun("r4");
  assert.equal(started.Status, "in_progress");
  assert.equal(get(store).runsByTemplate[T2].find((r) => r.ID === "r4").Status, "in_progress");
  assert.ok(activeRunIdsOf(get(store)).includes("r4"));
});

test("resync reads the runs again, so a run started while away shows as running", async () => {
  const routes = serviceRoutes();
  const { store } = setup(routes);
  await store.populate();
  await store.loadRuns(T2);
  // While the app was disconnected, r4 started and r3 finished.
  routes[`GET /armory/template/${T2}/run`] = { items: [run("r3", T2, "complete"), run("r4", T2, "in_progress")] };
  await store.resync();
  assert.deepEqual(get(store).runsByTemplate[T2].map((r) => [r.ID, r.Status]), [
    ["r3", "complete"],
    ["r4", "in_progress"],
  ]);
  assert.deepEqual(activeRunIdsOf(get(store)).sort(), ["r2", "r4"]);
});

test("resync keeps the selection, drafts, run settings and search", async () => {
  const routes = serviceRoutes();
  const { store } = setup(routes);
  await store.populate();
  const [first] = get(store).templates;
  store.selectTemplate(first);
  store.updateTemplateDraft(T1, { name: "First", description: "login", rawTemplate: "edited, unsaved" });
  store.updateRunSettings(T1, { attackType: "broadside", useHTTPS: false, selectedWordlists: ["words.txt"], maxConcurrent: 3 });
  store.selectRun(T1, "r1");
  store.setSearch("fir");
  routes["GET /wordlist"] = { items: [{ name: "new.txt", size: 9 }, { name: "words.txt", size: 120 }] };
  await store.resync();
  const state = get(store);
  assert.equal(state.selectedTemplateId, T1);
  assert.equal(state.templateDraft.rawTemplate, "edited, unsaved");
  assert.equal(state.runSettingsByTemplate[T1].attackType, "broadside");
  assert.equal(state.selectedRunByTemplate[T1], "r1");
  assert.equal(state.search, "fir");
  assert.deepEqual(state.wordlists.map((w) => w.Name), ["new.txt", "words.txt"]);
});

test("resync drops a template deleted while away", async () => {
  const routes = serviceRoutes();
  const { store } = setup(routes);
  await store.populate();
  routes["GET /armory/template"] = { items: [{ id: T1, name: "First", description: "login" }] };
  await store.resync();
  assert.deepEqual(get(store).templates.map((t) => t.ID), [T1]);
});

test("resync reads the open run's traffic again, keeping the open pair", async () => {
  const routes = serviceRoutes();
  let pairs = [summary(1)];
  routes["GET /traffic"] = () => ({ items: [...pairs].reverse(), next_cursor: null, as_of: pairs.at(-1).id, index: { complete: true } });
  const { store } = setup(routes);
  await store.populate();
  await store.runTraffic.open("r2");
  store.runTraffic.clickPair("p0001");
  pairs = [summary(1), summary(2)];
  await store.resync();
  assert.deepEqual(get(store.runTraffic).list.rows.map((r) => r.ID), ["p0001", "p0002"]);
  assert.equal(get(store.runTraffic).openId, "p0001");
});

test("cancelling the active runs cancels each and waits until none is running", async () => {
  const routes = serviceRoutes();
  const reads = { r2: 0, r3: 0 };
  for (const [id, template] of [["r2", T1], ["r3", T2]]) {
    routes[`POST /armory/run/${id}/cancel`] = run(id, template, "in_progress");
    // The run stops a moment after the cancel.
    routes[`GET /armory/run/${id}`] = () => run(id, template, ++reads[id] < 3 ? "in_progress" : "cancelled");
  }
  const { store, client } = setup(routes);
  await store.populate();
  await store.cancelActiveRuns({ sleep: async () => {} });
  const cancels = client.calls.filter(({ method, path }) => method === "POST" && path.endsWith("/cancel")).map(({ path }) => path);
  assert.deepEqual(cancels.sort(), ["/armory/run/r2/cancel", "/armory/run/r3/cancel"]);
  assert.deepEqual(reads, { r2: 3, r3: 3 });
  assert.deepEqual(activeRunIdsOf(get(store)), []);
});

test("a run that stopped on its own before the cancel isn't an error", async () => {
  const routes = serviceRoutes();
  routes["POST /armory/run/r2/cancel"] = { status: 400, body: { error: "run_not_active", message: "armory run is not active" } };
  routes["POST /armory/run/r3/cancel"] = run("r3", T2, "in_progress");
  routes["GET /armory/run/r2"] = run("r2", T1, "complete");
  routes["GET /armory/run/r3"] = run("r3", T2, "cancelled");
  const { store } = setup(routes);
  await store.populate();
  await store.cancelActiveRuns({ sleep: async () => {} });
  assert.deepEqual(activeRunIdsOf(get(store)), []);
});

test("cancelling gives up when a run keeps running", async () => {
  const routes = serviceRoutes();
  routes[`GET /armory/template/${T2}/run`] = { items: [] };
  routes["POST /armory/run/r2/cancel"] = run("r2", T1, "in_progress");
  routes["GET /armory/run/r2"] = run("r2", T1, "in_progress");
  const { store } = setup(routes);
  await store.populate();
  let now = 0;
  await assert.rejects(
    store.cancelActiveRuns({ timeoutMs: 1000, sleep: async (ms) => (now += ms), now: () => now }),
    /timed out cancelling active Armory runs/,
  );
});

test("pausing a run keeps it active and counts it paused, and resuming it runs again", async () => {
  const { store, client, routes } = setup();
  await store.populate();
  await store.loadRuns(T1);
  routes["POST /armory/run/r2/pause"] = run("r2", T1, "paused", { progress: { entries: 7, failed_attempts: 0 } });
  const paused = await store.pauseRun("r2");
  assert.equal(paused.Status, "paused");
  let state = get(store);
  assert.equal(state.runsByTemplate[T1].find((r) => r.ID === "r2").Status, "paused");
  assert.deepEqual(activeCountsOf(state), { total: 2, paused: 1, byTemplate: { [T1]: 1, [T2]: 1 }, pausedByTemplate: { [T1]: 1 } });

  routes["POST /armory/run/r2/resume"] = run("r2", T1, "in_progress");
  await store.resumeRun("r2");
  state = get(store);
  assert.equal(state.runsByTemplate[T1].find((r) => r.ID === "r2").Status, "in_progress");
  assert.equal(activeCountsOf(state).paused, 0);
  assert.deepEqual(
    client.calls.filter(({ method }) => method === "POST").map(({ path }) => path),
    ["/armory/run/r2/pause", "/armory/run/r2/resume"],
  );
});

for (const [command, action, before, reply] of [
  ["resumeRun", "resume", "paused", "in_progress"],
  ["pauseRun", "pause", "in_progress", "paused"],
]) {
  test(`a ${action} reply that arrives after the run's complete event leaves it complete`, async () => {
    const { store, routes } = setup();
    await store.populate();
    await store.loadRuns(T1);
    store.onRun(run("r2", T1, before));
    // The run finishes while the command is answering: its event lands
    // before the reply, which still calls it active.
    routes[`POST /armory/run/r2/${action}`] = () => {
      store.onRun(run("r2", T1, "complete"));
      return run("r2", T1, reply);
    };
    await store[command]("r2");
    const state = get(store);
    assert.equal(state.runsByTemplate[T1].find((r) => r.ID === "r2").Status, "complete");
    assert.deepEqual(activeRunIdsOf(state), ["r3"]);
    assert.deepEqual(activeCountsOf(state), { total: 1, paused: 0, byTemplate: { [T2]: 1 }, pausedByTemplate: {} });
  });
}

test("an armory.run.updated event to paused, then cancelled, moves the run through the active set", async () => {
  const { store } = setup();
  await store.populate();
  store.onRun(run("r3", T2, "paused"));
  assert.deepEqual(activeCountsOf(get(store)).pausedByTemplate, { [T2]: 1 });
  store.onRun(run("r3", T2, "cancelled"));
  assert.deepEqual(activeRunIdsOf(get(store)), ["r2"]);
});

for (const [command, code] of [["pauseRun", "run_not_in_progress"], ["resumeRun", "run_not_paused"]]) {
  test(`${command} refused with ${code} reads the run again and rejects with the code`, async () => {
    const { store, routes } = setup();
    await store.populate();
    await store.loadRuns(T1);
    const action = command === "pauseRun" ? "pause" : "resume";
    routes[`POST /armory/run/r2/${action}`] = { status: 400, body: { error: code } };
    routes["GET /armory/run/r2"] = run("r2", T1, "complete");
    await assert.rejects(store[command]("r2"), (err) => err.code === code);
    assert.equal(get(store).runsByTemplate[T1].find((r) => r.ID === "r2").Status, "complete");
    assert.deepEqual(activeRunIdsOf(get(store)), ["r3"]);
  });
}

// The Ledger's delete, as the page hands it to deleteRun and deleteTemplate: a bulk delete
// that takes a selection.
const deleteThrough = (client) => (selection) => client.post("/traffic/bulk/delete", { selection });

const writes = (client) =>
  client.calls.filter(({ method }) => method !== "GET").map(({ method, path }) => `${method} ${path}`);

test("deleting a run deletes every request it sent, whatever its traffic shows, then the run", async () => {
  const { store, client, routes } = setup();
  await store.populate();
  await store.loadRuns(T1);
  routes["GET /armory/run/r1"] = run("r1", T1, "complete");
  routes["GET /traffic"] = { items: [], as_of: "0190a000-0000-7000-8000-00000000000a" };
  routes["GET /armory/run/r1/failed-attempts"] = { items: [] };
  routes["POST /traffic/bulk/delete"] = { count: 3 };
  routes["DELETE /armory/run/r1"] = {};
  await store.runTraffic.open("r1");
  await store.runTraffic.filterGrpcStatus("error");

  await store.deleteRun("r1", { deleteRequests: deleteThrough(client) });
  assert.deepEqual(writes(client), ["POST /traffic/bulk/delete", "DELETE /armory/run/r1"]);
  assert.deepEqual(client.calls.find(({ method }) => method === "POST").body, {
    selection: {
      query: 'metadata.armory_run_id = "r1"',
      exclusion: [],
      as_of: "ffffffff-ffff-ffff-ffff-ffffffffffff",
    },
  });
  assert.deepEqual(get(store).runsByTemplate[T1].map((r) => r.ID), ["r2"]);
});

test("a run whose requests can't be deleted stays", async () => {
  const { store, client, routes } = setup();
  await store.populate();
  await store.loadRuns(T1);
  routes["GET /armory/run/r1"] = run("r1", T1, "complete");
  routes["POST /traffic/bulk/delete"] = { status: 409, body: { error: "launch_pending", request_ids: ["p1"] } };
  await assert.rejects(store.deleteRun("r1", { deleteRequests: deleteThrough(client) }), (err) => err.code === "launch_pending");
  assert.deepEqual(writes(client), ["POST /traffic/bulk/delete"]);
  assert.deepEqual(get(store).runsByTemplate[T1].map((r) => r.ID), ["r1", "r2"]);
});

test("a run that fails to go after its requests drops their rows, and deleting it again finishes", async () => {
  const { store, client, routes } = setup();
  await store.populate();
  await store.loadRuns(T1);
  let rows = [{ id: "p1", method: "GET", host: "acme.test", path: "/", metadata: {} }];
  routes["GET /armory/run/r1"] = run("r1", T1, "complete");
  routes["GET /traffic"] = () => ({ items: rows, as_of: "p1" });
  routes["GET /armory/run/r1/failed-attempts"] = { items: [] };
  routes["POST /traffic/bulk/delete"] = () => {
    const count = rows.length;
    rows = [];
    return { count };
  };
  routes["DELETE /armory/run/r1"] = { status: 500, body: { error: "internal" } };
  await store.runTraffic.open("r1");
  store.runTraffic.clickPair("p1");
  assert.equal(get(store.runTraffic).openId, "p1");

  const deleteRequests = deleteThrough(client);
  await assert.rejects(store.deleteRun("r1", { deleteRequests }), (err) => err.status === 500);
  assert.deepEqual(get(store).runsByTemplate[T1].map((r) => r.ID), ["r1", "r2"]);
  assert.deepEqual(get(store.runTraffic).list.rows, []);
  assert.equal(get(store.runTraffic).openId, null, "the drawer closes");

  routes["DELETE /armory/run/r1"] = {};
  await store.deleteRun("r1", { deleteRequests });
  assert.deepEqual(get(store).runsByTemplate[T1].map((r) => r.ID), ["r2"]);
});

test("deleting a run another client started again refuses with run_active, deletes nothing and shows it active", async () => {
  const { store, client, routes } = setup();
  await store.populate();
  await store.loadRuns(T2);
  routes["GET /armory/run/r4"] = run("r4", T2, "paused");
  await assert.rejects(
    store.deleteRun("r4", { deleteRequests: deleteThrough(client) }),
    (err) => err.code === "run_active",
  );
  assert.deepEqual(writes(client), []);
  assert.equal(get(store).runsByTemplate[T2].find((r) => r.ID === "r4").Status, "paused");
});

test("deleting a template deletes the requests of every run it has, read afresh, then the template", async () => {
  const { store, client, routes } = setup();
  await store.populate();
  // The page listed one run; the others were made elsewhere since.
  routes[`GET /armory/template/${T1}/run`] = { items: [run("r1", T1, "complete")] };
  await store.loadRuns(T1);
  routes[`GET /armory/template/${T1}/run`] = {
    items: [run("r1", T1, "complete"), run("r5", T1, "cancelled"), run("r6", T1, "failed")],
  };
  routes["POST /traffic/bulk/delete"] = { count: 3 };
  routes[`DELETE /armory/template/${T1}`] = { id: T1 };

  await store.deleteTemplate(T1, { deleteRequests: deleteThrough(client) });
  assert.deepEqual(writes(client), [
    "POST /traffic/bulk/delete",
    "POST /traffic/bulk/delete",
    "POST /traffic/bulk/delete",
    `DELETE /armory/template/${T1}`,
  ]);
  assert.deepEqual(
    client.calls.filter(({ method }) => method === "POST").map(({ body }) => body.selection),
    ["r1", "r5", "r6"].map((id) => ({
      query: `metadata.armory_run_id = "${id}"`,
      exclusion: [],
      as_of: "ffffffff-ffff-ffff-ffff-ffffffffffff",
    })),
  );
  assert.deepEqual(get(store).templates.map((t) => t.ID), [T2]);
  assert.equal(get(store).runsByTemplate[T1], undefined);
});

for (const status of ["in_progress", "paused"]) {
  test(`deleting a template with a run ${status} refuses, deletes nothing and shows the run`, async () => {
    const { store, client, routes } = setup();
    await store.populate();
    routes[`GET /armory/template/${T1}/run`] = { items: [run("r1", T1, "complete"), run("r5", T1, status)] };
    await assert.rejects(
      store.deleteTemplate(T1, { deleteRequests: deleteThrough(client) }),
      (err) => err.code === "template_has_active_run",
    );
    assert.deepEqual(writes(client), []);
    assert.deepEqual(get(store).templates.map((t) => t.ID), [T1, T2]);
    assert.deepEqual(get(store).runsByTemplate[T1].map((r) => r.Status), ["complete", status]);
  });
}

test("a template whose requests fail to go partway stays, drops the rows that went, and deleting it again finishes", async () => {
  const { store, client, routes } = setup();
  await store.populate();
  routes[`GET /armory/template/${T1}/run`] = { items: [run("r1", T1, "complete"), run("r5", T1, "complete")] };
  await store.loadRuns(T1);
  const sent = { r1: [{ id: "p1", method: "GET", host: "acme.test", path: "/", metadata: {} }] };
  let refuse = true;
  routes["GET /traffic"] = () => ({ items: sent.r1, as_of: "p1" });
  routes["GET /armory/run/r1/failed-attempts"] = { items: [] };
  routes["POST /traffic/bulk/delete"] = (_, { selection }) => {
    if (selection.query.includes("r5") && refuse) return { status: 500, body: { error: "internal" } };
    if (selection.query.includes("r1")) sent.r1 = [];
    return { count: 1 };
  };
  routes[`DELETE /armory/template/${T1}`] = { id: T1 };
  await store.runTraffic.open("r1");
  store.runTraffic.clickPair("p1");

  const deleteRequests = deleteThrough(client);
  await assert.rejects(store.deleteTemplate(T1, { deleteRequests }), (err) => err.status === 500);
  assert.equal(writes(client).includes(`DELETE /armory/template/${T1}`), false);
  assert.deepEqual(get(store).templates.map((t) => t.ID), [T1, T2]);
  assert.deepEqual(get(store.runTraffic).list.rows, []);
  assert.equal(get(store.runTraffic).openId, null, "the drawer closes");

  refuse = false;
  await store.deleteTemplate(T1, { deleteRequests });
  assert.equal(writes(client).at(-1), `DELETE /armory/template/${T1}`);
  assert.deepEqual(get(store).templates.map((t) => t.ID), [T2]);
});

test("cancelling the active runs cancels paused ones too", async () => {
  const routes = serviceRoutes();
  routes[`GET /armory/template/${T1}/run`] = { items: [run("r2", T1, "paused")] };
  routes[`GET /armory/template/${T2}/run`] = { items: [] };
  routes["POST /armory/run/r2/cancel"] = run("r2", T1, "cancelled");
  routes["GET /armory/run/r2"] = run("r2", T1, "cancelled");
  const { store, client } = setup(routes);
  await store.populate();
  await store.cancelActiveRuns({ sleep: async () => {} });
  assert.ok(client.calls.some(({ method, path }) => method === "POST" && path === "/armory/run/r2/cancel"));
  assert.deepEqual(activeRunIdsOf(get(store)), []);
});
