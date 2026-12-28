// The Service log: the service's own messages and the extensions' names,
// read through createServiceLogApi (over a fake service client) and kept by
// createServiceLogStore, live with log.added.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createServiceLogApi } from "./serviceLogApi.js";
import { createServiceLogStore } from "./createServiceLogStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const serviceRoutes = () => ({
  // Newest first, as the service pages them.
  "GET /logs": {
    items: [
      { id: "l2", timestamp: "2026-11-06T22:14:34+04:00", level: "WARN", message: "second", context: {}, request_id: "r1", extension_id: "e1" },
      { id: "l1", timestamp: "2026-11-06T22:14:33+04:00", level: "INFO", message: "first", context: {}, request_id: null, extension_id: null },
    ],
    next_cursor: null,
  },
  "GET /extensions": { items: [{ id: "e1", name: "compass", enabled: true }] },
  "GET /traffic/r1": { id: "r1", number: 17 },
});

function setup(routes = serviceRoutes()) {
  const client = fakeServiceClient(routes);
  const store = createServiceLogStore(createServiceLogApi(client));
  return { client, store };
}

test("populate reads the log oldest first, in the fields the Service log reads", async () => {
  const { store, client } = setup();
  await store.populate();
  const logs = get(store).logs;
  assert.deepEqual(
    logs.map((log) => [log.ID, log.Level, log.Message, log.RequestID, log.ExtensionID]),
    [
      ["l1", "INFO", "first", null, null],
      ["l2", "WARN", "second", "r1", "e1"],
    ],
  );
  assert.equal(logs[0].Timestamp, "2026-11-06T22:14:33+04:00");
  assert.ok(client.calls.some((call) => call.path === "/logs" && call.query?.limit === 500));
});

test("populate names extensions by id for a line's source", async () => {
  const { store } = setup();
  await store.populate();
  assert.deepEqual(get(store).extensionNames, { e1: "compass" });
});

test("a log line from the stream is added after the others", async () => {
  const { store } = setup();
  await store.populate();
  store.onLogs([{ id: "l3", timestamp: "2026-11-06T22:15:00+04:00", level: "ERROR", message: "live", context: {}, request_id: null, extension_id: null }]);
  assert.deepEqual(
    get(store).logs.map((log) => log.ID),
    ["l1", "l2", "l3"],
  );
  assert.equal(get(store).logs[2].Level, "ERROR");
});

test("a log line already read isn't added twice", async () => {
  const { store } = setup();
  await store.populate();
  store.onLogs([{ id: "l2", timestamp: "2026-11-06T22:14:34+04:00", level: "WARN", message: "second", context: {} }]);
  assert.equal(get(store).logs.length, 2);
});

test("resync keeps the lines until the new ones arrive, then replaces them", async () => {
  const routes = serviceRoutes();
  const { store } = setup(routes);
  await store.populate();

  let answer;
  routes["GET /logs"] = () => new Promise((resolve) => (answer = resolve));
  const resynced = store.resync();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(get(store).logs.length, 2, "nothing blanks while the service answers");

  answer({
    items: [{ id: "l3", timestamp: "2026-11-06T22:20:00+04:00", level: "INFO", message: "while away", context: {} }, ...serviceRoutes()["GET /logs"].items],
    next_cursor: null,
  });
  await resynced;
  assert.deepEqual(get(store).logs.map((log) => log.ID), ["l1", "l2", "l3"]);
});

test("a failed read leaves the other part", async (t) => {
  const routes = serviceRoutes();
  delete routes["GET /extensions"];
  const { store } = setup(routes);
  t.mock.method(console, "error", () => {});
  await store.populate();
  assert.equal(get(store).logs.length, 2);
  assert.deepEqual(get(store).extensionNames, {});
});

test("clear forgets the last project's lines and drops a read still in flight", async () => {
  const routes = serviceRoutes();
  let answer;
  routes["GET /logs"] = () => new Promise((resolve) => (answer = resolve));
  const { store } = setup(routes);
  const loading = store.populate();
  store.clear();
  answer(serviceRoutes()["GET /logs"]);
  await loading;
  assert.deepEqual(get(store).logs, []);
});

test("pairNumber reads the number of the pair a line names, null when it's gone", async () => {
  const { store, client } = setup();
  assert.equal(await store.pairNumber("r1"), 17);
  assert.equal(await store.pairNumber("gone"), null);
  const call = client.calls.find((c) => c.path === "/traffic/r1");
  assert.deepEqual(call.query, { raw: false }, "without bodies");
});

test("onLogs applies a batch of live logs in one store update and respects the cap", () => {
  const { store } = setup();
  let updates = 0;
  const unsub = store.subscribe(() => updates++);
  updates = 0;
  store.onLogs([
    { id: "b1", timestamp: "2026-10-07T09:00:01Z", level: "INFO", message: "first" },
    { id: "b2", timestamp: "2026-10-07T09:00:02Z", level: "WARN", message: "second" },
    { id: "b1", timestamp: "2026-10-07T09:00:01Z", level: "INFO", message: "dup" },
  ]);
  unsub();
  assert.equal(updates, 1);
  assert.deepEqual(
    get(store).logs.map((l) => l.ID),
    ["b1", "b2"],
  );

  // Pushing past MAX_LOGS (2000) trims the oldest entries and forgets their IDs.
  store.onLogs(
    Array.from({ length: 2003 }, (_, i) => ({
      id: `c${i}`,
      timestamp: "2026-10-07T09:00:03Z",
      level: "INFO",
      message: `m${i}`,
    })),
  );
  let logs = get(store).logs;
  assert.equal(logs.length, 2000);
  assert.equal(logs[0].ID, "c3");
  assert.equal(logs.at(-1).ID, "c2002");

  store.onLogs([{ id: "b1", timestamp: "2026-10-07T09:00:04Z", level: "INFO", message: "reused after eviction" }]);
  logs = get(store).logs;
  assert.equal(logs.length, 2000);
  assert.equal(logs[0].ID, "c4");
  assert.equal(logs.at(-1).ID, "b1");
});
