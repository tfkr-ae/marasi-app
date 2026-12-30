import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import {
  createCheckpointStore,
  isDirty,
  parseErrorOf,
  textOf,
} from "./createCheckpointStore.js";

// Base64 of the text, as Wails sends a Go []byte.
const b64 = (text) => Buffer.from(text).toString("base64");

const request = (id, path = `/${id}`, at = "2026-10-23T10:00:00Z") => ({
  ID: id,
  Type: "request",
  Raw: b64(`GET ${path} HTTP/1.1\r\nHost: x\r\n\r\n`),
  InterceptedAt: at,
});

// The error the service client gives for an item that has already left.
const goneError = (id) => new Error(`POST /checkpoint/${id}/forward: checkpoint_gone (${id}): not_found`);

// An in-memory Checkpoint: `held` is the queue in hold order.
function fakeApi(held = []) {
  const calls = [];
  const settle = (id) => {
    if (!api.held.some((item) => item.ID === id)) throw goneError(id);
    api.held = api.held.filter((item) => item.ID !== id);
  };
  const api = {
    calls,
    held,
    getItems: async () => {
      calls.push(["getItems"]);
      return api.held.map((item) => ({ ...item }));
    },
    getFlags: async () => ({ intercept: false, streamIntercept: false }),
    toggleIntercept: async () => true,
    forward: async (id, body, interceptResponse) => {
      calls.push(["forward", id, body, interceptResponse]);
      settle(id);
    },
    // The parse check: an error string, empty when the text parses.
    checkParse: (text, type) => {
      calls.push(["checkParse", text, type]);
      return text.startsWith("BROKEN") ? `malformed HTTP ${type}` : "";
    },
    // forwardMany and dropMany: an id no longer held is gone.
    onBulk: () => {},
    forwardMany: async (items) => {
      calls.push(["forwardMany", items.map((item) => ({ ...item }))]);
      return settleMany(items.map((item) => item.ID));
    },
    dropMany: async (ids) => {
      calls.push(["dropMany", [...ids]]);
      return settleMany(ids);
    },
    drop: async (id) => {
      calls.push(["drop", id]);
      settle(id);
    },
  };
  function settleMany(ids) {
    const held = new Set(api.held.map((item) => item.ID));
    api.held = api.held.filter((item) => !ids.includes(item.ID));
    api.onBulk();
    const done = ids.filter((id) => held.has(id)).length;
    return { Done: done, Gone: ids.length - done };
  }
  return api;
}

async function loaded(held) {
  const api = fakeApi(held);
  const store = createCheckpointStore(api);
  await store.populate();
  api.calls.length = 0;
  return { api, store };
}

const ids = (state) => state.items.map((item) => item.ID);
const callsTo = (api, name) => api.calls.filter((call) => call[0] === name);

// Marasi drops the item because its client left, then sends checkpoint.dropped.
function abandon(api, store, id) {
  const item = api.held.find((held) => held.ID === id);
  api.held = api.held.filter((held) => held.ID !== id);
  store.onEvents([{ left: { ID: id, Type: item.Type, Reason: "abandoned" } }]);
}

test("the oldest item takes the selection when nothing is selected", async () => {
  const { api, store } = await loaded();
  assert.equal(get(store).selectedId, null);

  store.onEvents([{ held: request("a") }, { held: request("b") }]);
  assert.equal(get(store).selectedId, "a");
  assert.deepEqual(callsTo(api, "getItems"), []);
});

test("a newly held item does not take the selection", async () => {
  const { api, store } = await loaded([request("a"), request("b")]);
  store.pick("b");

  store.onEvents([{ held: request("c") }]);
  assert.equal(get(store).selectedId, "b");
  assert.deepEqual(callsTo(api, "getItems"), []);
});

test("a drop of the last item moves the selection to the previous one", async () => {
  const { api, store } = await loaded([request("a"), request("b"), request("c")]);
  store.pick("c");
  await store.drop("c");
  assert.deepEqual(api.calls, [["drop", "c"]]);
  assert.equal(get(store).selectedId, "b");

  await store.drop("b");
  await store.drop("a");
  assert.equal(get(store).selectedId, null);
});

test("forward can intercept the response, which is held under the same id", async () => {
  const { api, store } = await loaded([
    request("a", "/a", "2026-10-23T10:00:00Z"),
    request("b", "/b", "2026-10-23T10:00:01Z"),
  ]);
  const responseA = { ...request("a", "/a", "2026-10-23T10:00:02Z"), Type: "response" };
  await store.edit("a", "GET /a-edited HTTP/1.1\r\nHost: x\r\n\r\n");
  api.forward = async (id, body, interceptResponse) => {
    api.calls.push(["forward", id, body, interceptResponse]);
    // The response can arrive on the event stream before POST /forward answers.
    store.onEvents([{ held: responseA }]);
  };
  await store.forward("a", { interceptResponse: true });
  // A late checkpoint.forwarded for the request must not remove the response,
  // and a replayed checkpoint.held for the forwarded request is ignored.
  store.onEvents([
    { left: { ID: "a", Type: "request", Reason: "forwarded" } },
    { held: request("a", "/a", "2026-10-23T10:00:00Z") },
  ]);
  assert.deepEqual(callsTo(api, "forward"), [["forward", "a", "GET /a-edited HTTP/1.1\r\nHost: x\r\n\r\n", true]]);
  assert.deepEqual(callsTo(api, "getItems"), []);
  assert.deepEqual(
    get(store).items.map((item) => [item.ID, item.Type]),
    [["b", "request"], ["a", "response"]],
  );
  assert.equal(get(store).selectedId, "b");
  assert.equal(isDirty(get(store), "a"), false);
});

test("an abandoned item leaves the queue and passes the selection on", async () => {
  const { api, store } = await loaded([request("a"), request("b"), request("c")]);
  store.pick("b");
  const reports = [];
  store.onAbandon((report) => reports.push(report));

  abandon(api, store, "b");
  assert.deepEqual(ids(get(store)), ["a", "c"]);
  assert.equal(get(store).selectedId, "c");
  assert.equal(reports.length, 1);
  assert.equal(reports[0].editLost, false);
  assert.equal(reports[0].item.ID, "b");
  assert.deepEqual(callsTo(api, "getItems"), []);
});

test("abandoning an edited item reports the edit as lost", async () => {
  const { api, store } = await loaded([request("a"), request("b")]);
  const reports = [];
  store.onAbandon((report) => reports.push(report));
  await store.edit("a", "GET /edited HTTP/1.1\r\nHost: x\r\n\r\n");
  abandon(api, store, "a");
  assert.equal(reports.length, 1);
  assert.equal(reports[0].editLost, true);
  assert.deepEqual(get(store).editsById, {});
  // Unknown or already-reported holds emit nothing more.
  store.onEvents([
    { left: { ID: "gone", Type: "request", Reason: "abandoned" } },
    { left: { ID: "a", Type: "request", Reason: "abandoned" } },
  ]);
  assert.equal(reports.length, 1);
});

test("pick toggles picks and extends a range from the anchor", async () => {
  const { store } = await loaded(["a", "b", "c", "d", "e"].map((id) => request(id)));
  store.pick("b");
  assert.deepEqual(get(store).picked, []);

  store.pick("d", { toggle: true });
  assert.deepEqual(get(store).picked, ["b", "d"]);
  assert.equal(get(store).selectedId, "d");

  store.pick("b", { toggle: true });
  assert.deepEqual(get(store).picked, ["d"]);

  // The ⌘-click on b moved the anchor there.
  store.pick("a", { range: true });
  assert.deepEqual(get(store).picked, ["a", "b"]);
  assert.equal(get(store).selectedId, "a");

  // The dock lists items by host, so a range follows the order it is given.
  store.pick("e", { range: true, order: ["a", "c", "e", "b", "d"] });
  assert.deepEqual(get(store).picked, ["e", "b"]);

  store.pick("c");
  assert.deepEqual(get(store).picked, []);
  assert.equal(get(store).selectedId, "c");
});

test("an edit that doesn't parse has a parse error and is not forwarded", async () => {
  const { api, store } = await loaded([request("a"), request("b")]);
  await store.edit("a", "BROKEN /admin");
  assert.deepEqual(api.calls, [["checkParse", "BROKEN /admin", "request"]]);
  assert.equal(parseErrorOf(get(store), "a"), "malformed HTTP request");
  assert.equal(parseErrorOf(get(store), "b"), "");

  assert.equal(await store.forward("a"), "unparsed");
  assert.deepEqual(ids(get(store)), ["a", "b"]);

  await store.edit("a", "GET /admin HTTP/1.1\r\nHost: x\r\n\r\n");
  assert.equal(parseErrorOf(get(store), "a"), "");
  assert.equal(await store.forward("a"), "forwarded");
});

test("a forward that fails reads the queue again and rethrows", async () => {
  const { api, store } = await loaded([request("a"), request("b")]);
  api.forward = async () => {
    api.held = api.held.filter((item) => item.ID !== "b");
    throw new Error("connection reset");
  };

  await assert.rejects(store.forward("a"), /connection reset/);
  assert.deepEqual(ids(get(store)), ["a"]);
});

test("WebSocket payloads are not parsed", async () => {
  const { api, store } = await loaded([
    { ID: "w", Type: "websocket", Payload: b64("hi"), Direction: "server" },
  ]);
  await store.edit("w", "BROKEN");
  assert.deepEqual(api.calls, []);
  assert.equal(parseErrorOf(get(store), "w"), "");
});

test("bulk forward acts on the ids at the click, skipping parse errors and counting gone", async () => {
  const { api, store } = await loaded(["a", "b", "c", "d"].map((id) => request(id)));
  const edited = "GET /a2 HTTP/1.1\r\nHost: x\r\n\r\n";
  await store.edit("a", edited);
  await store.edit("c", "BROKEN");
  store.pick("b");
  // d's client left, and its checkpoint.dropped event hasn't arrived.
  api.held = api.held.filter((item) => item.ID !== "d");
  // e is held while the bulk forward runs.
  api.onBulk = () => {
    const e = request("e", "/e", "2026-10-23T10:00:05Z");
    api.held.push(e);
    store.onEvents([{ held: e }]);
  };

  const ids_ = ["a", "b", "c", "d"];
  const result = await store.bulk("forward", ids_);
  ids_.length = 0;

  assert.deepEqual(callsTo(api, "forwardMany"), [
    [
      "forwardMany",
      [
        { ID: "a", Type: "request", Body: edited },
        { ID: "b", Type: "request", Body: "" },
        { ID: "d", Type: "request", Body: "" },
      ],
    ],
  ]);
  assert.deepEqual(result, { done: 2, skipped: 1, gone: 1, failed: 0, text: "Forwarded 2 · 1 skipped · 1 gone" });
  assert.deepEqual(ids(get(store)), ["c", "e"]);
  assert.equal(get(store).selectedId, "c");
  assert.equal(isDirty(get(store), "c"), true);
  assert.deepEqual(callsTo(api, "getItems"), []);
});

test("bulk keeps skipped items picked", async () => {
  const { store } = await loaded([request("a"), request("b")]);
  await store.edit("b", "BROKEN");
  store.pick("a");
  store.pick("b", { toggle: true });
  await store.bulk("forward", get(store).picked);
  assert.deepEqual(get(store).picked, ["b"]);
});

test("bulk drop drops edits that don't parse too", async () => {
  const { api, store } = await loaded([request("a"), request("b"), request("c")]);
  await store.edit("b", "BROKEN");
  const result = await store.bulk("drop", ["a", "b"]);
  assert.deepEqual(callsTo(api, "dropMany"), [["dropMany", ["a", "b"]]]);
  assert.deepEqual(result, { done: 2, skipped: 0, gone: 0, failed: 0, text: "Dropped 2" });
  assert.deepEqual(ids(get(store)), ["c"]);
});

test("clear empties the queue, the selection and the edits", async () => {
  const { store } = await loaded([request("a"), request("b")]);
  await store.edit("a", "BROKEN");
  store.pick("b", { toggle: true });
  store.clear();
  const state = get(store);
  assert.deepEqual(
    [state.items, state.selectedId, state.picked, state.editsById, state.parseErrorsById],
    [[], null, [], {}, {}],
  );
});

test("an edit back to the held text is not dirty, ignoring CRLF", async () => {
  const { store } = await loaded([request("a")]);
  await store.edit("a", "GET /a HTTP/1.1\nHost: x\n\n");
  assert.equal(isDirty(get(store), "a"), false);
});

test("held HTTP responses preserve lossless rawBytes alongside text without affecting isDirty", async () => {
  const head = Buffer.from("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\n\r\n", "ascii");
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe]);
  const raw = Buffer.concat([head, png]);
  const { store } = await loaded([
    {
      ID: "res-bin",
      Type: "response",
      Raw: raw.toString("base64"),
      InterceptedAt: "2026-10-23T10:00:00Z",
    },
  ]);
  const item = get(store).items[0];
  assert.ok(item.rawBytes instanceof Uint8Array);
  assert.deepEqual([...item.rawBytes], [...raw]);
  assert.ok(item.text.startsWith("HTTP/1.1 200 OK\r\nContent-Type: image/png\r\n\r\n"));
  assert.equal(isDirty(get(store), "res-bin"), false);
});

test("arriving items keep InterceptedAt hold order across zones and nanoseconds", async () => {
  const { store } = await loaded([request("b", "/b", "2026-10-23T10:00:01.000000500Z")]);
  store.onEvents([
    // Later by 1 nanosecond, in a negative offset
    { held: request("c", "/c", "2026-10-23T05:00:01.000000501-05:00") },
    // Earlier, in a positive offset
    { held: request("a", "/a", "2026-10-23T14:00:01.000000499+04:00") },
    // Equal timestamp to c keeps arrival order
    { held: request("d", "/d", "2026-10-23T10:00:01.000000501Z") },
  ]);
  assert.deepEqual(ids(get(store)), ["a", "b", "c", "d"]);
});

test("events landing during a full read are neither lost nor undone by an older answer", async () => {
  let resolveRead;
  const api = fakeApi();
  api.getItems = () =>
    new Promise((resolve) => {
      resolveRead = resolve;
    });
  const store = createCheckpointStore(api);
  const loading = store.populate();

  // Before the initial read lands, c arrives and b leaves. c must not take
  // selection ahead of the older item a in the read's answer.
  store.onEvents([
    { held: request("c", "/c", "2026-10-23T10:00:03Z") },
    { left: { ID: "b", Type: "request", Reason: "forwarded" } },
  ]);
  assert.equal(get(store).selectedId, null);

  resolveRead([
    request("a", "/a", "2026-10-23T10:00:01Z"),
    request("b", "/b", "2026-10-23T10:00:02Z"),
  ]);
  await loading;

  assert.deepEqual(ids(get(store)), ["a", "c"]);
  assert.equal(get(store).selectedId, "a");
});

test("replayed duplicates do not duplicate items, drop edits, or notify subscribers", async () => {
  const { store } = await loaded([request("a")]);
  await store.edit("a", "GET /edited HTTP/1.1\r\nHost: x\r\n\r\n");
  let updates = 0;
  const stop = store.subscribe(() => updates++);
  updates = 0;

  store.onEvents([{ held: request("a") }]);
  stop();
  assert.deepEqual(ids(get(store)), ["a"]);
  assert.equal(isDirty(get(store), "a"), true);
  assert.equal(updates, 0);
});

test("a burst of events applies in one store update, and an incomplete event falls back to a full read", async () => {
  const { api, store } = await loaded();
  let updates = 0;
  const stop = store.subscribe(() => updates++);
  updates = 0;

  const batch = Array.from({ length: 200 }, (_, i) => ({
    held: request(`r${i}`, `/${i}`, `2026-10-23T10:00:${String(i % 60).padStart(2, "0")}.${String(i).padStart(9, "0")}Z`),
  }));
  store.onEvents(batch);
  stop();
  assert.equal(get(store).items.length, 200);
  assert.equal(updates, 1);
  assert.deepEqual(callsTo(api, "getItems"), []);

  api.held = [request("from-read")];
  store.onEvents([{}]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callsTo(api, "getItems").length, 1);
  assert.deepEqual(ids(get(store)), ["from-read"]);
});

test("proto.schema.changed rereads only when a stream item is held", async () => {
  const { api, store } = await loaded([request("a")]);
  store.onSchemasChanged();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(callsTo(api, "getItems"), []);

  store.onEvents([
    {
      held: {
        ID: "s",
        Type: "stream",
        PairID: "p1",
        Direction: "request",
        Framing: "grpc",
        Payload: b64("hi"),
        Text: null,
        Flags: 0,
        Compressed: false,
        Metadata: {},
        InterceptedAt: "2026-10-23T10:00:01Z",
      },
    },
  ]);
  store.onSchemasChanged();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callsTo(api, "getItems").length, 1);
});
