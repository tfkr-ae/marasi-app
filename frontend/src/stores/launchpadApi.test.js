// Launchpad over the service: createLaunchpadApi (over a fake service client)
// maps the control API's routes and shapes to what createLaunchpadStore
// reads, including a cancel that lost the race. The store's own logic has its fake-api
// suites in launchpadStore.test.js and the rest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createLaunchpadApi, launchpadsChangedBy, toLaunch as toLaunchEvent, toLaunchpadSummary } from "./launchpadApi.js";
import { toRequestEvent, toResponseEvent } from "./trafficApi.js";
import { createLaunchpadStore, isDraftDirty, launchpadHostsSupported, LAUNCHPAD_SETTLE_MS } from "./createLaunchpadStore.js";
import { entrySearchQuery } from "../lib/launchpad/entrySearch.js";
import { pendingLaunchIDs } from "../lib/launchPending.js";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { timed } from "../lib/testTime.js";

const b64 = (text) => Buffer.from(text, "utf8").toString("base64");

const summary = (id, number, fields = {}) => ({
  id,
  number,
  scheme: "https",
  method: "GET",
  host: "a.test",
  path: `/${id}`,
  status: "200 OK",
  status_code: 200,
  content_type: "text/plain",
  length: "2",
  metadata: {},
  requested_at: "2026-11-06T22:07:49.626213+04:00",
  responded_at: "2026-11-06T22:07:49.726213+04:00",
  highlight: null,
  upstream_proxy: { name: "", address: "" },
  ...fields,
});

// ---- Entries (GET /launchpad/{id}) ----

test("an entry carries its name, blank when Marasi gives none", async () => {
  const items = [summary("a", 1, { name: "Login as admin" }), summary("b", 2, { name: "" }), summary("c", 3)];
  const api = createLaunchpadApi({ get: async () => ({ items }) });
  const entries = await api.getEntries("lp1");
  assert.deepEqual(entries.map((e) => [e.Name, e.Path]), [["Login as admin", "/a"], ["", "/b"], ["", "/c"]]);
});

// ---- Search across launchpads (GET /launchpad/search) ----

const needle = entrySearchQuery("needle-7f").query;

test("search is one GET /launchpad/search, mapping each launchpad to its matching entries", async () => {
  const client = fakeServiceClient({
    "GET /launchpad/search": (query) => {
      assert.equal(query.q, needle);
      return { lp1: ["orig", "shared"], lp2: ["shared"] };
    },
  });
  const result = await createLaunchpadApi(client).searchEntries(needle);
  assert.deepEqual(result, { EntriesByLaunchpad: { lp1: ["orig", "shared"], lp2: ["shared"] }, QueryError: null });
  assert.deepEqual(client.calls.map(({ method, path }) => `${method} ${path}`), ["GET /launchpad/search"]);
});

test("search reports an invalid query as data, positioned in the researcher's text", async () => {
  const client = fakeServiceClient({
    "GET /launchpad/search": { status: 400, body: { error: "invalid_query", message: "unbalanced parenthesis", position: 4 } },
  });
  const result = await createLaunchpadApi(client).searchEntries(needle);
  assert.deepEqual(result, { EntriesByLaunchpad: {}, QueryError: { Message: "unbalanced parenthesis", Position: 4 } });
});

test("search passes on a failure that isn't a query error", async () => {
  const client = fakeServiceClient({
    "GET /launchpad/search": { status: 500, body: { error: "internal_server_error" } },
  });
  await assert.rejects(createLaunchpadApi(client).searchEntries(needle), /internal_server_error/);
});

test("search forwards an AbortSignal to GET /launchpad/search", async () => {
  const ac = new AbortController();
  let seen = null;
  const api = createLaunchpadApi({
    get: async (path, query, options) => {
      seen = { path, query, options };
      return { lp1: ["a"] };
    },
  });
  await api.searchEntries(needle, { signal: ac.signal });
  assert.equal(seen.path, "/launchpad/search");
  assert.deepEqual(seen.query, { q: needle });
  assert.equal(seen.options?.signal, ac.signal);
});

// ---- The store over the adapter ----

const RAW_A = "GET /a HTTP/1.1\r\nHost: a.test\r\n\r\n";
const RAW_B = "POST /b HTTP/1.1\r\nHost: a.test\r\n\r\nnaïve";

const pair = (id, number, raw, response = null) => ({
  id,
  number,
  note: "",
  metadata: {},
  highlight: null,
  request: { scheme: "https", method: "GET", host: "a.test", path: `/${id}`, raw: b64(raw), requested_at: "2026-11-06T22:07:49+04:00" },
  response: response ?? { status: "", status_code: -1, content_type: "", length: "", raw: "", responded_at: null },
  upstream_proxy: null,
});

// One launchpad "Login" with entries a and b, both answered.
function loginRoutes(extra = {}) {
  const answered = { status: "200 OK", status_code: 200, content_type: "text/plain", length: "2", raw: b64("HTTP/1.1 200 OK\r\n\r\nok"), responded_at: "2026-11-06T22:07:50+04:00" };
  return {
    "GET /launchpad": { items: [{ id: "lp1", name: "Login", description: "auth flow", entry_count: 2, last_status_code: 200, hosts: ["a.test"] }] },
    "GET /launchpad/lp1": { id: "lp1", name: "Login", description: "auth flow", items: [summary("a", 1), summary("b", 2)] },
    "GET /traffic/a": pair("a", 1, RAW_A, answered),
    "GET /traffic/b": pair("b", 2, RAW_B, answered),
    "GET /launch": { items: [] },
    ...extra,
  };
}

function setup(routes = loginRoutes()) {
  const client = fakeServiceClient(routes);
  const store = createLaunchpadStore(createLaunchpadApi(client));
  return { client, store };
}

test("populate lists launchpads and seeds the draft from the last entry's raw request as text", async () => {
  const { store } = setup();
  await store.populate();
  const state = get(store);
  assert.deepEqual(state.launchpads, [
    { ID: "lp1", Name: "Login", Description: "auth flow", EntryCount: 2, LastStatusCode: 200, Hosts: ["a.test"], NewestEntryID: "b" },
  ]);
  assert.deepEqual(state.entriesByLaunchpad.lp1.map((e) => [e.ID, e.Number, e.StatusCode]), [["a", 1, 200], ["b", 2, 200]]);
  assert.equal(state.draftsByLaunchpad.lp1.raw, RAW_B);
  assert.equal(state.detailsById.b.Response.Raw, "HTTP/1.1 200 OK\r\n\r\nok");
  assert.equal(isDraftDirty(state, "lp1"), false);
});

test("launch sends the draft as base64 over the draft's scheme and records it pending", async () => {
  const { client, store } = setup(loginRoutes({ "POST /launchpad/lp1/launch": { launch_id: "c", status: "pending" } }));
  await store.populate();
  store.updateDraft("lp1", "GET /é HTTP/1.1\nHost: a.test\n\n");
  const id = await store.launch("lp1");
  assert.equal(id, "c");
  const { body } = client.calls.find(({ method, path }) => method === "POST" && path === "/launchpad/lp1/launch");
  assert.deepEqual(body, { raw: b64("GET /é HTTP/1.1\nHost: a.test\n\n"), scheme: "https" });
  assert.equal(get(store).launchesById.c.Status, "pending");
});

test("launch events from the stream end a pending launch", async () => {
  const { store } = setup(loginRoutes({ "POST /launchpad/lp1/launch": { launch_id: "c", status: "pending" } }));
  await store.populate();
  await store.launch("lp1");
  store.onLaunchFinished(toLaunchEvent({ launch_id: "c", launchpad_id: "lp1", status: "failed", reason: "network_error" }));
  assert.deepEqual(get(store).launchesById.c, { ID: "c", LaunchpadID: "lp1", Status: "failed", Reason: "network_error" });
});

test("cancelling a launch that already ended records its final state without an error", async () => {
  const routes = loginRoutes({
    "GET /launch": { items: [{ launch_id: "c", launchpad_id: "lp1", status: "pending" }] },
    "POST /launch/c/cancel": { status: 409, body: { error: "launch_finished", launch_id: "c", launchpad_id: "lp1", status: "completed" } },
  });
  const { store } = setup(routes);
  await store.populate();
  await store.cancelLaunch("lp1");
  assert.equal(get(store).launchesById.c.Status, "completed");
});

test("deleting a launchpad with a pending launch keeps the launch_pending code and learns the launch", async () => {
  let pending = [];
  const routes = loginRoutes({
    "GET /launch": () => ({ items: pending }),
    "DELETE /launchpad/lp1": () => {
      pending = [{ launch_id: "c", launchpad_id: "lp1", status: "pending" }];
      return { status: 409, body: { error: "launch_pending", request_ids: ["c"] } };
    },
  });
  const { store } = setup(routes);
  await store.populate();
  const err = await store.deleteLaunchpad("lp1").catch((e) => e);
  assert.deepEqual(pendingLaunchIDs(err), ["c"]);
  assert.equal(get(store).launchesById.c.Status, "pending");
  assert.equal(get(store).launchpads.length, 1);
});

test("a move the service refuses because an entry left the source reads as stale", async () => {
  const routes = loginRoutes({
    "GET /launchpad": {
      items: [
        { id: "lp1", name: "Login", description: "", entry_count: 2, last_status_code: 200 },
        { id: "lp2", name: "Other", description: "", entry_count: 0, last_status_code: null },
      ],
    },
    "GET /launchpad/lp2": { id: "lp2", items: [] },
    "POST /launchpad/lp1/move": { status: 404, body: { error: "not_found" } },
  });
  const { store } = setup(routes);
  await store.populate();
  const result = await store.moveEntries({ sourceId: "lp1", targetId: "lp2", ids: ["a"] });
  assert.equal(result.refused, "An entry is no longer in Login; nothing was moved");
});

test("a move sends the target and the entry to go before, and selects the moved entries", async () => {
  const { client, store } = setup(loginRoutes({
    "POST /launchpad/lp1/move": { source_launchpad_id: "lp1", target_launchpad_id: "lp1", request_ids: ["b"] },
  }));
  await store.populate();
  const result = await store.moveEntries({ sourceId: "lp1", targetId: "lp1", ids: ["b"], before: "a" });
  assert.deepEqual(result, { moved: ["b"], refused: null });
  const { body } = client.calls.find(({ path }) => path === "/launchpad/lp1/move");
  assert.deepEqual(body, { request_ids: ["b"], target_launchpad_id: "lp1", before_request_id: "a" });
});

test("renaming an entry sends the name to its link and shows the one Marasi stored", async () => {
  const { client, store } = setup(loginRoutes({
    "POST /launchpad/lp1/link/b": { launchpad_id: "lp1", request_id: "b", name: "Stored" },
  }));
  await store.populate();
  await store.renameEntry("lp1", "b", "Log in");
  assert.deepEqual(client.calls.find(({ path }) => path === "/launchpad/lp1/link/b").body, { name: "Log in" });
  assert.equal(get(store).entriesByLaunchpad.lp1.find((e) => e.ID === "b").Name, "Stored");
});

test("removing entries unlinks them from the launchpad in bulk and reports the count", async () => {
  const { client, store } = setup(loginRoutes({ "POST /traffic/bulk/unlink": { count: 1 } }));
  await store.populate();
  const result = await store.removeEntries("lp1", ["a"]);
  assert.equal(result.removed, 1);
  const { body } = client.calls.find(({ path }) => path === "/traffic/bulk/unlink");
  assert.deepEqual(body, { selection: { ids: ["a"] }, launchpad_id: "lp1" });
});

test("linking entries to a test case names it by its keyed id", async () => {
  const { client, store } = setup(loginRoutes({ "POST /traffic/bulk/link": { count: 2 } }));
  await store.populate();
  assert.equal(await store.linkEntriesToRecord(["a", "b"], "test_case", "t1"), 2);
  const { body } = client.calls.find(({ path }) => path === "/traffic/bulk/link");
  assert.deepEqual(body, { selection: { ids: ["a", "b"] }, test_case_id: "t1" });
});

test("a launched entry arriving over the stream reads its raw request and response from the service", async () => {
  const routes = loginRoutes({ "POST /launchpad/lp1/launch": { launch_id: "c", status: "pending" } });
  const { store } = setup(routes);
  await store.populate();
  store.updateDraft("lp1", RAW_A);
  await store.launch("lp1");
  routes["GET /traffic/c"] = pair("c", 3, RAW_A);
  await store.onRequest(toRequestEvent({ id: "c", number: 3, scheme: "https", method: "GET", host: "a.test", path: "/a", metadata: {}, requested_at: "t" }));
  let state = get(store);
  assert.equal(state.detailsById.c.Request.Raw, RAW_A);
  assert.equal(state.selectedEntryByLaunchpad.lp1, "c");
  assert.equal(isDraftDirty(state, "lp1"), false);
  routes["GET /traffic/c"] = pair("c", 3, RAW_A, { status: "201 Created", status_code: 201, content_type: "text/plain", length: "0", raw: b64("HTTP/1.1 201 Created\r\n\r\n"), responded_at: "t2" });
  await store.onResponse(toResponseEvent({ id: "c", status: "201 Created", status_code: 201, content_type: "text/plain", length: "0", metadata: {}, responded_at: "t2" }));
  state = get(store);
  assert.equal(state.detailsById.c.Response.Raw, "HTTP/1.1 201 Created\r\n\r\n");
  assert.equal(state.entriesByLaunchpad.lp1.at(-1).StatusCode, 201);
});

// ---- A response that is announced around the pair's reads ----

const answered = { status: "200 OK", status_code: 200, content_type: "text/plain", length: "2", raw: b64("HTTP/1.1 200 OK\r\n\r\nhi"), responded_at: "t2" };
const waiting = (id, number) => pair(id, number, RAW_A, { status: "", status_code: -1, raw: "", responded_at: null });
const responseOf = (id) => toResponseEvent({ id, status: "200 OK", status_code: 200, content_type: "text/plain", length: "2", metadata: {}, responded_at: "t2" });

timed("a response announced before Marasi has stored it is read again", async () => {
  const routes = loginRoutes({ "POST /launchpad/lp1/launch": { launch_id: "c", status: "pending" }, "GET /traffic/c": waiting("c", 3) });
  const { store } = setup(routes);
  await store.populate();
  await store.launch("lp1");
  await store.onRequest(toRequestEvent({ id: "c", number: 3, scheme: "https", method: "GET", host: "a.test", path: "/a", metadata: {}, requested_at: "t" }));
  let reads = 0;
  routes["GET /traffic/c"] = () => (++reads < 3 ? waiting("c", 3) : pair("c", 3, RAW_A, answered));
  await store.onResponse(responseOf("c"));
  assert.equal(get(store).detailsById.c.Response?.Raw, "HTTP/1.1 200 OK\r\n\r\nhi");
  assert.equal(reads, 3);
});

test("a response that arrives while its entry is first read isn't missed", async () => {
  const routes = loginRoutes();
  const { store } = setup(routes);
  await store.populate();
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let reads = 0;
  routes["GET /traffic/a"] = async () => {
    if (++reads > 1) return pair("a", 1, RAW_A, answered);
    await held;
    return waiting("a", 1);
  };
  const opening = store.ensureDetails("a");
  const arriving = store.onResponse(responseOf("a"));
  await arriving;
  release();
  await opening;
  assert.equal(get(store).detailsById.a.Response?.Raw, "HTTP/1.1 200 OK\r\n\r\nhi");
});

timed("selecting a launch that was answered at once doesn't lose its response", async () => {
  const request = toRequestEvent({ id: "c", number: 3, scheme: "https", method: "GET", host: "a.test", path: "/a", metadata: {}, requested_at: "t" });
  const routes = loginRoutes({ "POST /launchpad/lp1/launch": { launch_id: "c", status: "pending" } });
  const { store } = setup(routes);
  await store.populate();
  await store.launch("lp1");
  // The request's read is overtaken by the response's, so selecting the entry
  // reads once more, and Marasi has still not stored the response.
  let reads = 0;
  routes["GET /traffic/c"] = () => (++reads < 5 ? waiting("c", 3) : pair("c", 3, RAW_A, answered));
  await Promise.all([store.onRequest(request), store.onResponse(responseOf("c"))]);
  const state = get(store);
  assert.equal(state.selectedEntryByLaunchpad.lp1, "c");
  assert.equal(state.detailsById.c.Response?.Raw, "HTTP/1.1 200 OK\r\n\r\nhi");
});

test("an entry opened as it arrives gets its request as the draft, not an empty one", async () => {
  const arriving = (id, number) => toRequestEvent({ id, number, scheme: "https", method: "GET", host: "a.test", path: `/${id}`, metadata: {}, requested_at: "t" });
  const routes = loginRoutes();
  const { store } = setup(routes);
  await store.populate();
  for (const id of ["c", "d"]) store.onLaunchStarted({ ID: id, LaunchpadID: "lp1", Status: "pending", Reason: "" });
  // Another client launched it, and its request is still being read.
  let release;
  const held = new Promise((resolve) => (release = resolve));
  routes["GET /traffic/c"] = async () => (await held, waiting("c", 3));
  const arrived = store.onRequest(arriving("c", 3));
  const opened = store.selectEntry("lp1", "c");
  release();
  await Promise.all([arrived, opened]);
  let state = get(store);
  assert.equal(state.draftsByLaunchpad.lp1.raw, RAW_A);
  assert.equal(isDraftDirty(state, "lp1"), false);

  // Another entry clicked meanwhile keeps the selection.
  let releaseD;
  const heldD = new Promise((resolve) => (releaseD = resolve));
  routes["GET /traffic/d"] = async () => (await heldD, waiting("d", 4));
  const arrivedD = store.onRequest(arriving("d", 4));
  const openedD = store.selectEntry("lp1", "d");
  await store.selectEntry("lp1", "a");
  releaseD();
  await Promise.all([arrivedD, openedD]);
  state = get(store);
  assert.equal(state.selectedEntryByLaunchpad.lp1, "a");
  assert.equal(state.draftsByLaunchpad.lp1.seededFrom, "a");
});

test("a linked pair that wasn't launched here shows its response when it arrives", async () => {
  const routes = loginRoutes({ "GET /traffic/a": waiting("a", 1) });
  const { store } = setup(routes);
  await store.populate();
  await store.ensureDetails("a");
  assert.equal(get(store).detailsById.a.Response, null);
  routes["GET /traffic/a"] = pair("a", 1, RAW_A, answered);
  await store.onResponse(responseOf("a"));
  assert.equal(get(store).detailsById.a.Response?.Raw, "HTTP/1.1 200 OK\r\n\r\nhi");
});

test("a response of a pair no entry shows reads nothing", async () => {
  const { client, store } = setup(loginRoutes());
  await store.populate();
  const before = client.calls.length;
  await store.onResponse(responseOf("elsewhere"));
  assert.equal(client.calls.length, before);
});

// ---- Resync after a reconnect to the same project ----

test("resync replaces server data in place and keeps the draft, selection and search", async () => {
  const routes = loginRoutes({
    "POST /launchpad/lp1/launch": { launch_id: "c", status: "pending" },
    "GET /launch": { items: [{ launch_id: "c", launchpad_id: "lp1", status: "pending" }] },
  });
  const { store } = setup(routes);
  await store.populate();
  await store.selectEntry("lp1", "a");
  store.toggleEntry("lp1", "b");
  store.updateDraft("lp1", "GET /edited HTTP/1.1\nHost: a.test\n\n");
  store.setSearch("ab");

  // While the app was away: entry c arrived and answered, its launch ended,
  // and a second launchpad was made elsewhere.
  routes["GET /launchpad"] = {
    items: [
      { id: "lp1", name: "Login", description: "auth flow", entry_count: 3, last_status_code: 201 },
      { id: "lp2", name: "Made elsewhere", description: "", entry_count: 0, last_status_code: null },
    ],
  };
  routes["GET /launchpad/lp1"] = { id: "lp1", items: [summary("a", 1), summary("b", 2), summary("c", 3, { status_code: 201 })] };
  routes["GET /launch"] = { items: [] };
  routes["GET /launch/c"] = { launch_id: "c", launchpad_id: "lp1", status: "completed" };
  const before = get(store);

  await store.resync();

  const state = get(store);
  assert.deepEqual(state.launchpads.map((l) => [l.ID, l.EntryCount]), [["lp1", 3], ["lp2", 0]]);
  assert.deepEqual(state.entriesByLaunchpad.lp1.map((e) => e.ID), ["a", "b", "c"]);
  assert.equal(state.launchesById.c.Status, "completed");
  assert.equal(state.draftsByLaunchpad.lp1, before.draftsByLaunchpad.lp1);
  assert.equal(isDraftDirty(state, "lp1"), true);
  assert.equal(state.selectedLaunchpadId, "lp1");
  assert.equal(state.selectedEntryByLaunchpad.lp1, "a");
  assert.deepEqual(state.entrySelection, before.entrySelection);
  assert.equal(state.search, "ab");
});

test("resync rereads a loaded pair that had no response yet", async () => {
  const routes = loginRoutes();
  routes["GET /traffic/b"] = pair("b", 2, RAW_B);
  const { store } = setup(routes);
  await store.populate();
  assert.equal(get(store).detailsById.b.Response, null);
  routes["GET /traffic/b"] = pair("b", 2, RAW_B, { status: "200 OK", status_code: 200, content_type: "text/plain", length: "2", raw: b64("HTTP/1.1 200 OK\r\n\r\nok"), responded_at: "t" });
  await store.resync();
  assert.equal(get(store).detailsById.b.Response.StatusCode, 200);
});

// ---- An entry's metadata (the entry menu's views) ----

test("an entry's metadata is the service's object", async () => {
  const api = createLaunchpadApi(fakeServiceClient({ "GET /traffic/a/metadata": { launch: { status: "completed" } } }));
  assert.deepEqual(await api.getMetadata("a"), { launch: { status: "completed" } });
});

test("a launch ending while its request's details are still being read seeds the draft from the stored request", async () => {
  const routes = loginRoutes({ "POST /launchpad/lp1/launch": { launch_id: "c", status: "pending" } });
  const { store } = setup(routes);
  await store.populate();
  const launched = "GET /c HTTP/1.1\nHost: a.test\n\n";
  const stored = "GET https://a.test/c HTTP/1.1\r\n\r\n";
  store.updateDraft("lp1", launched);
  await store.launch("lp1");
  const reads = [];
  routes["GET /traffic/c"] = () => new Promise((resolve) => reads.push(resolve));
  const arrival = store.onRequest(toRequestEvent({ id: "c", number: 3, scheme: "https", method: "GET", host: "a.test", path: "/c", metadata: {}, requested_at: "t" }));
  const ended = store.onLaunchFinished(toLaunchEvent({ launch_id: "c", launchpad_id: "lp1", status: "completed" }));
  const answer = (body) => reads.forEach((resolve) => resolve(body));
  answer(pair("c", 3, stored, { status: "200 OK", status_code: 200, content_type: "text/plain", length: "2", raw: b64("HTTP/1.1 200 OK\r\n\r\nok"), responded_at: "t2" }));
  await Promise.all([arrival, ended]);
  const state = get(store);
  assert.equal(state.selectedEntryByLaunchpad.lp1, "c");
  assert.equal(state.draftsByLaunchpad.lp1.raw, stored);
  assert.equal(isDraftDirty(state, "lp1"), false);
});

test("launchpad events map to the store's summary, and traffic.changed names the launchpads it touches", () => {
  assert.deepEqual(toLaunchpadSummary({ id: "lp1", name: "Login", description: "auth" }), {
    ID: "lp1",
    Name: "Login",
    Description: "auth",
  });
  const selection = { ids: ["p1"] };
  assert.deepEqual(launchpadsChangedBy({ change: "link", selection, target: { kind: "launchpad", id: "lp1" } }), ["lp1"]);
  assert.deepEqual(launchpadsChangedBy({ change: "link", selection, target: { kind: "finding", id: "f1" } }), []);
  assert.equal(launchpadsChangedBy({ change: "delete", selection }), null);
  assert.equal(launchpadsChangedBy({ change: "highlight", selection }), null);
});

const streamedPair = (requestEnding) => ({
  id: "0190s",
  number: 2,
  request: { method: "POST", raw: b64("POST /svc/Call HTTP/1.1\r\n\r\n") },
  response: { status_code: -1, raw: null },
  streamed: { request: { framing: "grpc", ending: requestEnding }, response: null },
});

test("getRawDetails gives a streamed pair's request joined from its messages, ready to launch", async () => {
  const joined = "POST /svc/Call HTTP/1.1\r\nContent-Length: 7\r\n\r\n\u0000\u0000\u0000\u0000\u0002hi";
  const client = fakeServiceClient({
    "GET /traffic/0190s": streamedPair("complete"),
    "GET /traffic/0190s/request/joined": { id: "0190s", raw: b64(joined), streamed: true, messages: 1, omitted: 0 },
  });
  const details = await createLaunchpadApi(client).getRawDetails("0190s");
  assert.equal(details.Request.Raw, joined);
  assert.equal(details.Request.RawBase64, b64(joined), "the bytes as Marasi joined them, for a launch");
  assert.equal(details.RequestStreaming, false);
});

test("launch sends the request's own bytes when given them, the draft's text otherwise", async () => {
  // A protobuf varint is not UTF-8: as text it would come back as U+FFFD.
  const bytes = Buffer.from([0x50, 0x4f, 0x53, 0x54, 0x0d, 0x0a, 0x0d, 0x0a, 0xad, 0x9c, 0xf5]).toString("base64");
  const client = fakeServiceClient({ "POST /launchpad/lp1/launch": { launch_id: "l1" } });
  const api = createLaunchpadApi(client);
  await api.launch("POST\r\n\r\n�", "lp1", false, bytes);
  assert.deepEqual(client.calls.at(-1).body, { raw: bytes, scheme: "http" });
  await api.launch("GET / HTTP/1.1\r\n\r\n", "lp1", true);
  assert.deepEqual(client.calls.at(-1).body, { raw: b64("GET / HTTP/1.1\r\n\r\n"), scheme: "https" });
});

test("getRawDetails marks a streamed pair whose request is still streaming, keeping its stored request", async () => {
  const client = fakeServiceClient({
    "GET /traffic/0190s": streamedPair(null),
    "GET /traffic/0190s/request/joined": { status: 409, body: { error: "stream_request_open", message: "still carried" } },
  });
  const details = await createLaunchpadApi(client).getRawDetails("0190s");
  assert.equal(details.Request.Raw, "POST /svc/Call HTTP/1.1\r\n\r\n");
  assert.equal(details.RequestStreaming, true);
});

test("getRawDetails reads no joined request for an ordinary pair, or one whose only streamed direction is the response", async () => {
  const sse = { ...streamedPair(null), streamed: { request: null, response: { framing: "sse", ending: null } } };
  const client = fakeServiceClient({
    "GET /traffic/0190a": { id: "0190a", number: 1, request: { method: "GET", raw: b64("GET /") }, response: { status_code: 200, raw: null } },
    "GET /traffic/0190s": sse,
  });
  const api = createLaunchpadApi(client);
  assert.equal((await api.getRawDetails("0190a")).RequestStreaming, false);
  assert.equal((await api.getRawDetails("0190s")).RequestStreaming, false);
  assert.ok(client.calls.every((call) => !call.path.endsWith("/request/joined")));
});

test("getRawDetails asks for the full pair via POST /traffic/read, with its raw text", async () => {
  const client = fakeServiceClient({
    "POST /traffic/read": {
      items: [{ id: "0190a", number: 1, request: { method: "GET", raw: "R0VUIC8=" }, response: { status_code: 200, raw: null } }],
      missing: [],
    },
  });
  const details = await createLaunchpadApi(client).getRawDetails("0190a");
  assert.deepEqual(client.calls.at(-1).body, { ids: ["0190a"] });
  assert.equal(details.Request.Raw, "GET /");
});

// ---- Launchpad Hosts summaries & older-Marasi degradation ----

test("GET /launchpad maps hosts as lowercased distinct strings, or null when absent on older Marasi", async () => {
  const client = fakeServiceClient({
    "GET /launchpad": {
      items: [
        { id: "lp1", name: "API", description: "", entry_count: 3, last_status_code: 200, hosts: ["API.Example.COM", "auth.example.com:8443", "api.example.com", "  "] },
        { id: "lp2", name: "Empty", description: "", entry_count: 0, last_status_code: null, hosts: [] },
        { id: "lp3", name: "Legacy", description: "", entry_count: 1, last_status_code: 200 },
      ],
    },
  });
  const launchpads = await createLaunchpadApi(client).getLaunchpads();
  assert.deepEqual(
    launchpads.map((lp) => [lp.ID, lp.Hosts]),
    [
      ["lp1", ["api.example.com", "auth.example.com:8443"]],
      ["lp2", []],
      ["lp3", null],
    ],
  );
});

test("launchpadHostsSupported is true with zero launchpads or all arrays, false once any launchpad lacks Hosts", async () => {
  assert.equal(launchpadHostsSupported({ launchpads: [] }), true);
  assert.equal(launchpadHostsSupported({ launchpads: [{ ID: "a", Hosts: [] }, { ID: "b", Hosts: ["x.test"] }] }), true);
  assert.equal(launchpadHostsSupported({ launchpads: [{ ID: "a", Hosts: ["x.test"] }, { ID: "b", Hosts: null }] }), false);

  // Older Marasi omits `hosts` even on a single launchpad: loading its entries must not flip support on.
  const { store } = setup(
    loginRoutes({
      "GET /launchpad": { items: [{ id: "lp1", name: "Login", description: "auth flow", entry_count: 2, last_status_code: 200 }] },
      "POST /launchpad": { id: "lp2" },
    }),
  );
  await store.populate();
  assert.equal(get(store).launchpads[0].Hosts, null);
  assert.equal(launchpadHostsSupported(get(store)), false);

  // Creating a new launchpad against an older Marasi keeps Hosts null (unsupported).
  await store.createLaunchpad({ name: "Scratch" });
  assert.equal(get(store).launchpads.find((l) => l.ID === "lp2").Hosts, null);
  assert.equal(launchpadHostsSupported(get(store)), false);
});

test("loading entries recomputes Hosts by frequency desc, newest capture ID desc, then alphabetically", async () => {
  const { store } = setup({
    "GET /launchpad": {
      items: [
        { id: "lp1", name: "Mix", description: "", entry_count: 5, last_status_code: 200, hosts: ["stale.test"] },
      ],
    },
    "GET /launchpad/lp1": {
      id: "lp1",
      name: "Mix",
      description: "",
      items: [
        summary("01-a", 1, { host: "B.Test" }),
        summary("02-b", 2, { host: "a.test" }),
        summary("03-c", 3, { host: "c.test:8080" }),
        summary("04-d", 4, { host: "A.TEST" }),
        summary("05-e", 5, { host: "" }),
        summary("06-f", 6, { host: "c.test:8080" }),
      ],
    },
    "GET /traffic/06-f": pair("06-f", 6, RAW_A),
    "GET /launch": { items: [] },
  });
  await store.populate();
  // c.test:8080 (count 2, maxId 06-f) beats a.test (count 2, maxId 04-d), then b.test (count 1); blank excluded.
  assert.deepEqual(get(store).launchpads[0].Hosts, ["c.test:8080", "a.test", "b.test"]);
  assert.equal(launchpadHostsSupported(get(store)), true);
});

test("Hosts updates live on request arrival (loaded and unloaded) and on remote entry changes", async (t) => {
  let lp2Hosts = ["alpha.test"];
  const { store } = setup({
    "GET /launchpad": () => ({
      items: [
        { id: "lp1", name: "Loaded", description: "", entry_count: 1, last_status_code: 200, hosts: ["a.test"] },
        { id: "lp2", name: "Unloaded", description: "", entry_count: 1, last_status_code: 200, hosts: lp2Hosts },
      ],
    }),
    "GET /launchpad/lp1": { id: "lp1", name: "Loaded", description: "", items: [summary("01", 1, { host: "a.test" })] },
    "GET /traffic/01": pair("01", 1, RAW_A),
    "GET /traffic/02": pair("02", 2, RAW_A),
    "GET /traffic/03": pair("03", 3, RAW_A),
    "GET /launch": { items: [] },
    "POST /launchpad": { id: "lp3" },
  });
  await store.populate();
  assert.deepEqual(get(store).launchpads.find((l) => l.ID === "lp1").Hosts, ["a.test"]);
  assert.deepEqual(get(store).launchpads.find((l) => l.ID === "lp2").Hosts, ["alpha.test"]);

  // Live launch arrival on loaded lp1: count tie (1 vs 1) broken by newest ID -> b.test becomes primary!
  store.onLaunchStarted(toLaunchEvent({ launch_id: "02", launchpad_id: "lp1", status: "pending" }));
  await store.onRequest(toRequestEvent({ id: "02", number: 2, scheme: "https", method: "GET", host: "B.Test", path: "/2", requested_at: "2026-11-06T22:07:50Z" }));
  assert.deepEqual(get(store).launchpads.find((l) => l.ID === "lp1").Hosts, ["b.test", "a.test"]);

  // Live launch arrival on unloaded lp2: 1 vs 1 tie -> beta.test becomes primary immediately.
  store.onLaunchStarted(toLaunchEvent({ launch_id: "03", launchpad_id: "lp2", status: "pending" }));
  await store.onRequest(toRequestEvent({ id: "03", number: 3, scheme: "https", method: "GET", host: "Beta.Test", path: "/3", requested_at: "2026-11-06T22:07:51Z" }));
  assert.deepEqual(get(store).launchpads.find((l) => l.ID === "lp2").Hosts, ["beta.test", "alpha.test"]);

  // Remote entries change refreshes unloaded lp2's Hosts from GET /launchpad after settle.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  lp2Hosts = ["gamma.test", "alpha.test"];
  store.onEntriesChanged(["lp2"]);
  t.mock.timers.tick(LAUNCHPAD_SETTLE_MS);
  t.mock.timers.reset();
  await store.settled();
  assert.deepEqual(get(store).launchpads.find((l) => l.ID === "lp2").Hosts, ["gamma.test", "alpha.test"]);

  // Newly created launchpad gets Hosts: [] when supported.
  await store.createLaunchpad({ name: "Fresh" });
  assert.deepEqual(get(store).launchpads.find((l) => l.ID === "lp3").Hosts, []);
});

test("unloaded multi-host launchpad refreshes Hosts summary on live request arrival when majority or tie-break flips", async (t) => {
  // lp2 is unloaded with 2x a.test + 1x b.test; a live request to b.test ties 2-2 with newer ID.
  let lp2Hosts = ["a.test", "b.test"];
  let lp2Count = 3;
  const { store } = setup({
    "GET /launchpad": () => ({
      items: [
        { id: "lp1", name: "Open", description: "", entry_count: 1, last_status_code: 200, hosts: ["open.test"] },
        { id: "lp2", name: "Multi", description: "", entry_count: lp2Count, last_status_code: 200, hosts: lp2Hosts },
      ],
    }),
    "GET /launchpad/lp1": { id: "lp1", name: "Open", description: "", items: [summary("01", 1, { host: "open.test" })] },
    "GET /traffic/01": pair("01", 1, RAW_A),
    "GET /traffic/04": pair("04", 4, RAW_A),
    "GET /launch": { items: [] },
  });
  await store.populate();
  assert.equal(get(store).entriesByLaunchpad.lp2, undefined);
  assert.deepEqual(get(store).launchpads.find((l) => l.ID === "lp2").Hosts, ["a.test", "b.test"]);

  t.mock.timers.enable({ apis: ["setTimeout"] });
  lp2Hosts = ["b.test", "a.test"];
  lp2Count = 4;
  store.onLaunchStarted(toLaunchEvent({ launch_id: "04", launchpad_id: "lp2", status: "pending" }));
  await store.onRequest(
    toRequestEvent({ id: "04", number: 4, scheme: "https", method: "GET", host: "B.Test", path: "/4", requested_at: "2026-11-06T22:07:52Z" }),
  );
  t.mock.timers.tick(LAUNCHPAD_SETTLE_MS);
  t.mock.timers.reset();
  await store.settled();

  const lp2 = get(store).launchpads.find((l) => l.ID === "lp2");
  assert.deepEqual(lp2.Hosts, ["b.test", "a.test"]);
  assert.equal(lp2.EntryCount, 4);
});
