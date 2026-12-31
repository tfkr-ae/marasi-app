// The WebSocket modal over the service: createWebSocketStore driven through
// createWebSocketApi and a fake service client answering Marasi's
// /websocket, /traffic/{id}/websocket and /checkpoint routes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { serviceError } from "../lib/service/errors.js";
import {
  createWebSocketApi,
  toConnection,
  toMessage,
  toProgress,
  toHeldMessage,
  WEBSOCKET_PAYLOAD_PREFIX,
} from "./webSocketApi.js";
import { createWebSocketStore, FULL_MESSAGE_FAILED, OLDER_FAILED, READ_FAILED } from "./createWebSocketStore.js";

const b64 = (text) => Buffer.from(text).toString("base64");
const unb64 = (data) => Buffer.from(data, "base64").toString();

const connection = (overrides = {}) => ({
  id: "conn1",
  request_id: "up1",
  state: "open",
  transport: "wss",
  host: "example.com",
  path: "/socket",
  started_at: "2026-11-06T22:00:00+04:00",
  closed_at: null,
  close_code: 0,
  close_reason: "",
  deflate: { server_no_context_takeover: true, client_no_context_takeover: false, server_max_window_bits: 15, client_max_window_bits: 15 },
  removed_extensions: [],
  message_count: 3,
  ...overrides,
});

const message = (n) => ({
  id: `m${n}`,
  connection_id: "conn1",
  request_id: "up1",
  direction: n % 2 ? "client" : "server",
  opcode: 1,
  frame_count: 1,
  compressed: false,
  payload: b64(`message ${n}`),
  is_binary: false,
  created_at: `2026-11-06T22:00:0${n}+04:00`,
  metadata: {},
});

const heldMessage = (id, requestId = "up1", at = "2026-11-06T22:01:00+04:00") => ({
  id,
  type: "websocket",
  payload: b64("held"),
  opcode: 1,
  direction: "client",
  connection_id: "conn1",
  request_id: requestId,
  frame_count: 1,
  compressed: false,
  metadata: {},
  intercepted_at: at,
});

// `messages` newest first, as the service pages them, `pageSize` at a time.
// When `fullMessages` is supplied (id -> raw server message), GET /websocket/conn1/message/{id}
// answers from it; otherwise it falls back to `messages`.
function fakeService({ conn = connection(), messages = [3, 2, 1].map(message), fullMessages = null, held = [], pageSize = 2 } = {}) {
  const state = { conn, messages, fullMessages, held, websocket_intercept: false, calls: [] };
  const refuse = (method, path, status, error) => {
    throw serviceError({ method, path, status, body: { error } });
  };
  state.client = {
    get: async (path, query) => {
      state.calls.push(["GET", path, query]);
      if (path === "/traffic/up1/websocket" && state.conn) return state.conn;
      if (path === "/websocket/conn1" && state.conn) return state.conn;
      if (path === "/websocket/conn1/message") {
        const start = query?.cursor ? state.messages.findIndex((m) => m.id === query.cursor) : 0;
        const items = state.messages.slice(start, start + pageSize);
        const next = state.messages[start + pageSize];
        return { items, next_cursor: next ? next.id : null };
      }
      let single;
      if ((single = /^\/websocket\/conn1\/message\/([^/]+)$/.exec(path))) {
        const id = single[1];
        const found = state.fullMessages?.[id] ?? state.messages.find((m) => m.id === id);
        if (!found) refuse("GET", path, 404, "not_found");
        return found;
      }
      if (path === "/checkpoint") {
        const items = state.held.filter((item) => !query?.kind || item.type === query.kind);
        return { items, intercept: false, websocket_intercept: state.websocket_intercept };
      }
      refuse("GET", path, 404, "not_found");
    },
    post: async (path, body) => {
      state.calls.push(["POST", path, body]);
      let match;
      if ((match = /^\/checkpoint\/([^/]+)\/(forward|drop)$/.exec(path))) {
        if (!state.held.some((item) => item.id === match[1])) refuse("POST", path, 404, "not_found");
        state.held = state.held.filter((item) => item.id !== match[1]);
        return { items: state.held };
      }
      if (path === "/checkpoint/websocket-intercept") {
        state.websocket_intercept = body.websocket_intercept;
        return { items: state.held, intercept: false, websocket_intercept: state.websocket_intercept };
      }
      if (path === "/websocket/conn1/inject") {
        if (state.conn.state !== "open") refuse("POST", path, 409, "websocket_not_open");
        return message(9);
      }
      if (path === "/websocket/conn1/close") {
        state.conn = { ...state.conn, state: "closed", close_code: body.code };
        return state.conn;
      }
      refuse("POST", path, 404, "not_found");
    },
  };
  return state;
}

function setup(options) {
  const service = fakeService(options);
  const store = createWebSocketStore(createWebSocketApi(service.client));
  return { service, store };
}

const posts = (service) => service.calls.filter((call) => call[0] === "POST").map(([, path, body]) => [path, body]);

test("populate reads every page of the connection's messages, oldest first, and the connection", async () => {
  const { store } = setup();
  await store.populate("up1");
  const state = get(store);
  assert.deepEqual(state.messagesByRequestId.up1.map((m) => m.ID), ["m1", "m2", "m3"]);
  const [first] = state.messagesByRequestId.up1;
  assert.deepEqual(
    [first.RequestID, first.Direction, first.Payload, first.IsBinary, first.CreatedAt],
    ["up1", "client", b64("message 1"), false, "2026-11-06T22:00:01+04:00"],
  );
  const conn = state.connectionsByRequestId.up1;
  assert.deepEqual([conn.ID, conn.State, conn.Transport, conn.Host, conn.Path], ["conn1", "open", "wss", "example.com", "/socket"]);
  assert.equal(conn.Deflate.ServerNoContextTakeover, true);
});

test("an upgrade with no stored connection yet has no messages and no connection", async () => {
  const { store } = setup({ conn: null });
  await store.populate("up1");
  assert.deepEqual(get(store).messagesByRequestId.up1, []);
  assert.equal(get(store).connectionsByRequestId.up1, undefined);
});

test("inject finds the connection by its upgrade request and sends the payload", async () => {
  const { service, store } = setup();
  await store.inject("up1", "server", 1, "hello", true);
  await store.inject("up1", "client", 2, "", false);
  const sent = posts(service);
  assert.equal(sent[0][0], "/websocket/conn1/inject");
  assert.deepEqual({ ...sent[0][1], payload: unb64(sent[0][1].payload) }, { direction: "server", opcode: 1, payload: "hello", compress: "never" });
  assert.deepEqual(sent[1][1], { direction: "client", opcode: 2, payload: "", compress: "auto" });
});

test("inject on a closed connection rejects with the service's code", async () => {
  const { store } = setup({ conn: connection({ state: "closed" }) });
  await assert.rejects(store.inject("up1", "client", 1, "x", false), /websocket_not_open/);
});

test("closing the modal lets go of its messages and leaves the connection open", async () => {
  const { service, store } = setup();
  store.open("up1");
  store.open("up1");
  await store.populate("up1");
  store.close("up1");
  assert.equal(get(store).messagesByRequestId.up1.length, 3, "another modal still shows them");
  store.close("up1");
  assert.equal("up1" in get(store).messagesByRequestId, false);
  assert.equal(store.isOpen("up1"), false);
  assert.deepEqual(posts(service), []);

  // Opened again, it reads them again.
  store.open("up1");
  await store.populate("up1");
  assert.equal(get(store).messagesByRequestId.up1.length, 3);
});

test("closeConnection sends the code and reason and keeps the closed connection", async () => {
  const { service, store } = setup();
  await store.closeConnection("up1", 1000, "");
  assert.deepEqual(posts(service), [["/websocket/conn1/close", { code: 1000, reason: "" }]]);
  assert.equal(get(store).connectionsByRequestId.up1.State, "closed");
});

test("the Checkpoint tab shows the connection's oldest held message and forwards its edit", async () => {
  const { service, store } = setup({ held: [heldMessage("h1"), heldMessage("x1", "other"), heldMessage("h2")] });
  await store.populateInterception("up1");
  const [head] = get(store).interceptionsByRequestId.up1;
  assert.deepEqual([head.ID, head.RequestID, head.CreatedAt], ["h1", "up1", "2026-11-06T22:01:00+04:00"]);

  await store.forwardInterception("up1", "edited");
  const [[path, body]] = posts(service);
  assert.equal(path, "/checkpoint/h1/forward");
  assert.deepEqual({ ...body, payload: unb64(body.payload) }, { payload: "edited", opcode: 1 });
  assert.deepEqual(get(store).interceptionsByRequestId.up1.map((m) => m.ID), ["h2"]);
});

test("an unedited held message is forwarded without a payload, so as its own bytes", async () => {
  const { service, store } = setup({ held: [heldMessage("h1")] });
  await store.populateInterception("up1");
  await store.forwardInterception("up1");
  assert.deepEqual(posts(service), [["/checkpoint/h1/forward", {}]]);
});

test("the WebSocket intercept flag is read and turned over on the service", async () => {
  const { service, store } = setup();
  await store.populateInterceptFlag();
  assert.equal(get(store).wsInterceptEnabled, false);
  await store.toggleIntercept();
  assert.deepEqual(posts(service), [["/checkpoint/websocket-intercept", { websocket_intercept: true }]]);
  assert.equal(get(store).wsInterceptEnabled, true);
  store.setInterceptFlag(false);
  assert.equal(get(store).wsInterceptEnabled, false);
});

test("stream events map to the store's shapes", () => {
  assert.equal(toConnection(connection()).RequestID, "up1");
  assert.equal(toConnection(connection({ deflate: null })).Deflate, null);
  assert.equal(toMessage(message(1)).ID, "m1");
  assert.deepEqual(
    toProgress({ message_id: "m5", connection_id: "conn1", request_id: "up1", direction: "server", opcode: 2, bytes: 10, frames: 2 }),
    { MessageID: "m5", RequestID: "up1", Direction: "server", Opcode: 2, Bytes: 10, Frames: 2 },
  );
  assert.equal(toHeldMessage(heldMessage("h1")).CreatedAt, "2026-11-06T22:01:00+04:00");
});

test("resync reads the open connections again, keeping messages already shown", async () => {
  const { service, store } = setup({ held: [heldMessage("h1")] });
  await store.populate("up1");
  await store.populateInterception("up1");
  // While the stream was down: m4 arrived, h1 was forwarded elsewhere, h2
  // was held, and the connection closed.
  service.messages = [{ ...message(4), id: "m4" }, ...service.messages];
  service.held = [heldMessage("h2")];
  service.conn = { ...service.conn, state: "closed" };
  service.websocket_intercept = true;

  await store.resync();
  const state = get(store);
  assert.deepEqual(state.messagesByRequestId.up1.map((m) => m.ID), ["m1", "m2", "m3", "m4"]);
  assert.deepEqual(state.interceptionsByRequestId.up1.map((m) => m.ID), ["h2"]);
  assert.equal(state.connectionsByRequestId.up1.State, "closed");
  assert.equal(state.wsInterceptEnabled, true);
});

// Deferred promises for controlling each message page in flight.
function gatedPages(messages, pageSize = 2) {
  const service = fakeService({ messages, pageSize });
  const baseGet = service.client.get;
  const pending = [];
  service.client.get = (path, query) => {
    if (path !== "/websocket/conn1/message") return baseGet(path, query);
    return new Promise((resolve, reject) => {
      pending.push({
        cursor: query?.cursor ?? null,
        deliver: () => baseGet(path, query).then(resolve, reject),
        fail: (err) => reject(err),
      });
    });
  };
  const nextPage = async () => {
    for (let i = 0; i < 10 && pending.length === 0; i++) await Promise.resolve();
    assert.ok(pending.length > 0, "expected a message page request in flight");
    return pending.shift();
  };
  const store = createWebSocketStore(createWebSocketApi(service.client));
  return { service, store, pending, nextPage };
}

test("populate lands the newest page first, merges live messages without duplicates, and prepends older pages", async () => {
  const { store, nextPage } = gatedPages([6, 5, 4, 3, 2, 1].map(message), 2);
  store.open("up1");
  const loading = store.populate("up1");

  // Page 1 lands immediately with the newest messages while older ones are still loading.
  const p1 = await nextPage();
  assert.equal(p1.cursor, null);
  p1.deliver();
  const p2 = await nextPage();
  assert.equal(p2.cursor, "m4");
  assert.deepEqual(get(store).messagesByRequestId.up1.map((m) => m.ID), ["m5", "m6"]);
  assert.equal(get(store).historyByRequestId.up1.loading, true);
  assert.equal(get(store).historyByRequestId.up1.hasMore, true);

  // Live messages arrive mid-load: a duplicate of m6 and a new m7.
  store.onLiveEvents([
    { message: toMessage(message(6)) },
    { message: toMessage(message(7)) },
  ]);

  p2.deliver();
  const p3 = await nextPage();
  p3.deliver();
  await loading;

  const state = get(store);
  assert.deepEqual(state.messagesByRequestId.up1.map((m) => m.ID), ["m1", "m2", "m3", "m4", "m5", "m6", "m7"]);
  assert.equal(state.historyByRequestId.up1.loading, false);
  assert.equal(state.historyByRequestId.up1.hasMore, false);
  assert.equal(state.historyByRequestId.up1.cursor, null);
  assert.equal(state.historyByRequestId.up1.error, "");
});

test("a failed later page keeps what was read, reports OLDER_FAILED, and resumeReads continues from the cursor", async () => {
  const { service, store, nextPage } = gatedPages([6, 5, 4, 3, 2, 1].map(message), 2);
  store.open("up1");
  const first = store.populate("up1");

  (await nextPage()).deliver();
  const p2 = await nextPage();
  p2.fail(new TypeError("Failed to fetch"));
  await first;

  const afterFail = get(store);
  assert.deepEqual(afterFail.messagesByRequestId.up1.map((m) => m.ID), ["m5", "m6"]);
  assert.equal(afterFail.historyByRequestId.up1.loading, false);
  assert.equal(afterFail.historyByRequestId.up1.hasMore, true);
  assert.equal(afterFail.historyByRequestId.up1.cursor, "m4");
  assert.equal(afterFail.historyByRequestId.up1.error, OLDER_FAILED);

  // Resuming starts at the saved cursor (does not re-fetch page 1).
  const pageCallsBefore = service.calls.filter(([, p]) => p === "/websocket/conn1/message").length;
  const resumed = store.resumeReads();
  const retryP2 = await nextPage();
  assert.equal(retryP2.cursor, "m4");
  retryP2.deliver();
  (await nextPage()).deliver();
  await resumed;

  const afterResume = get(store);
  assert.deepEqual(afterResume.messagesByRequestId.up1.map((m) => m.ID), ["m1", "m2", "m3", "m4", "m5", "m6"]);
  assert.equal(afterResume.historyByRequestId.up1.hasMore, false);
  assert.equal(afterResume.historyByRequestId.up1.error, "");
  const pageCallsAfter = service.calls.filter(([, p]) => p === "/websocket/conn1/message").length;
  assert.equal(pageCallsAfter - pageCallsBefore, 2);
});

test("a failed first page reports READ_FAILED and retry loads the messages", async () => {
  const { store, nextPage } = gatedPages([2, 1].map(message), 2);
  store.open("up1");
  const first = store.populate("up1");
  (await nextPage()).fail(new TypeError("Failed to fetch"));
  await first;

  assert.deepEqual(get(store).messagesByRequestId.up1, []);
  assert.equal(get(store).historyByRequestId.up1.error, READ_FAILED);
  assert.equal(get(store).historyByRequestId.up1.hasMore, true);

  const retry = store.populate("up1");
  (await nextPage()).deliver();
  await retry;

  assert.deepEqual(get(store).messagesByRequestId.up1.map((m) => m.ID), ["m1", "m2"]);
  assert.equal(get(store).historyByRequestId.up1.error, "");
  assert.equal(get(store).historyByRequestId.up1.hasMore, false);
});

test("closing the modal or clearing the store stops further pages and drops in-flight answers", async () => {
  for (const stop of ["close", "clear"]) {
    const { store, pending, nextPage } = gatedPages([6, 5, 4, 3, 2, 1].map(message), 2);
    store.open("up1");
    const loading = store.populate("up1");

    (await nextPage()).deliver();
    const p2 = await nextPage();
    if (stop === "close") store.close("up1");
    else store.clear();

    p2.deliver();
    await loading;

    assert.equal("up1" in get(store).messagesByRequestId, false);
    assert.equal("up1" in get(store).historyByRequestId, false);
    assert.equal(pending.length, 0, "no further page requested after " + stop);
  }
});

test("loading 50,000 messages across 100 pages batches landings linearly", async () => {
  const total = 50_000;
  const pageSize = 500;
  const base = {
    connection_id: "conn1",
    request_id: "up1",
    direction: "client",
    opcode: 1,
    frame_count: 1,
    compressed: false,
    payload: "",
    is_binary: false,
    created_at: "2026-11-06T22:00:01+04:00",
    metadata: {},
  };
  const pageOf = (start) => {
    const len = Math.min(pageSize, total - start);
    const items = new Array(len);
    for (let i = 0; i < len; i++) {
      items[i] = { ...base, id: `m${String(total - start - i).padStart(6, "0")}` };
    }
    const nextIdx = start + len;
    return {
      items,
      next_cursor: nextIdx < total ? `m${String(total - nextIdx).padStart(6, "0")}` : null,
    };
  };
  const client = {
    get: async (path, query) => {
      if (path === "/traffic/up1/websocket") return connection();
      if (path === "/websocket/conn1/message") {
        const start = query?.cursor ? total - Number(query.cursor.slice(1)) : 0;
        return pageOf(start);
      }
      throw new Error("unexpected path " + path);
    },
  };
  const store = createWebSocketStore(createWebSocketApi(client));
  let updates = 0;
  const unsubscribe = store.subscribe(() => updates++);
  const start = process.cpuUsage();
  await store.populate("up1");
  const { user, system } = process.cpuUsage(start);
  const elapsed = (user + system) / 1000;
  unsubscribe();

  const loaded = get(store).messagesByRequestId.up1;
  assert.equal(loaded.length, total);
  assert.equal(loaded[0].ID, "m000001");
  assert.equal(loaded[total - 1].ID, "m050000");
  // Geometric batching avoids 100 full-list copies (O(N) landings, not O(N^2)).
  assert.ok(updates <= 12, `expected <= 12 store updates across 100 pages, got ${updates}`);
  assert.ok(elapsed < 500, `expected linear CPU time for 50,000 messages, got ${elapsed.toFixed(1)} ms`);
});

test("GetWebSocketMessagesPage requests payload_prefix, maps prefix fields, and loadFullMessage fetches and caches once", async () => {
  const fullPayload = "FULL-PAYLOAD-" + "x".repeat(2048);
  const prefixMsg = {
    ...message(2),
    payload: b64("FULL-PAYLOAD-xxx"),
    payload_size: fullPayload.length,
    payload_truncated: true,
  };
  const smallMsg = {
    ...message(1),
    payload_size: 9,
    payload_truncated: false,
  };
  const fullMsg = {
    ...message(2),
    payload: b64(fullPayload),
  };
  const { service, store } = setup({
    conn: connection({ message_count: 2 }),
    messages: [prefixMsg, smallMsg],
    fullMessages: { m2: fullMsg },
  });

  store.open("up1");
  await store.populate("up1");

  const listCall = service.calls.find(([, p]) => p === "/websocket/conn1/message");
  assert.equal(listCall[2].payload_prefix, WEBSOCKET_PAYLOAD_PREFIX);

  const [m1, m2] = get(store).messagesByRequestId.up1;
  assert.deepEqual([m1.PayloadTruncated, m1.PayloadSize], [false, 9]);
  assert.deepEqual([m2.PayloadTruncated, m2.PayloadSize, m2.ConnectionID], [true, fullPayload.length, "conn1"]);

  // Non-truncated message returns immediately without calling GET /websocket/conn1/message/m1.
  const gotSmall = await store.loadFullMessage("up1", m1);
  assert.equal(gotSmall.ID, "m1");
  assert.equal(service.calls.filter(([, p]) => p.startsWith("/websocket/conn1/message/")).length, 0);

  // Concurrent calls (e.g. select + Copy to Inject) deduplicate into one HTTP GET.
  const [a, b] = await Promise.all([store.loadFullMessage("up1", m2), store.loadFullMessage("up1", m2)]);
  assert.equal(service.calls.filter(([, p]) => p === "/websocket/conn1/message/m2").length, 1);
  assert.equal(unb64(a.Payload), fullPayload);
  assert.equal(unb64(b.Payload), fullPayload);
  assert.equal(a.PayloadTruncated, false);
  assert.equal(a.PayloadSize, fullPayload.length);

  // Store list is patched in place and subsequent calls hit cache with zero extra fetches.
  const patched = get(store).messagesByRequestId.up1.find((m) => m.ID === "m2");
  assert.equal(patched.PayloadTruncated, false);
  assert.equal(unb64(patched.Payload), fullPayload);
  const cached = await store.loadFullMessage("up1", m2);
  assert.equal(unb64(cached.Payload), fullPayload);
  assert.equal(service.calls.filter(([, p]) => p === "/websocket/conn1/message/m2").length, 1);

  // Duplicate truncated live event or resync never regresses the full payload back to a prefix.
  store.onLiveEvents([{ message: toMessage(prefixMsg) }]);
  assert.equal(unb64(get(store).messagesByRequestId.up1.find((m) => m.ID === "m2").Payload), fullPayload);
  assert.equal(get(store).messagesByRequestId.up1.find((m) => m.ID === "m2").PayloadTruncated, false);

  await store.resync();
  assert.equal(unb64(get(store).messagesByRequestId.up1.find((m) => m.ID === "m2").Payload), fullPayload);
  assert.equal(get(store).messagesByRequestId.up1.find((m) => m.ID === "m2").PayloadTruncated, false);
});

test("live truncated websocket.message increments MessageCount without auto-fetching full payload until loadFullMessage", async () => {
  const fullLive = "LIVE-BIG-" + "z".repeat(4096);
  const truncatedLive = {
    ...message(4),
    payload: b64("LIVE-BIG-zzz"),
    payload_size: fullLive.length,
    payload_truncated: true,
  };
  const { service, store } = setup({
    conn: connection({ message_count: 3 }),
    messages: [3, 2, 1].map(message),
    fullMessages: { m4: { ...message(4), payload: b64(fullLive) } },
  });
  store.open("up1");
  await store.populate("up1");
  assert.equal(get(store).connectionsByRequestId.up1.MessageCount, 3);

  // Duplicate m3 + new truncated m4 -> MessageCount increments by 1 (to 4), zero single-message GETs.
  store.onLiveEvents([
    { message: toMessage(message(3)) },
    { message: toMessage(truncatedLive) },
  ]);
  assert.equal(get(store).connectionsByRequestId.up1.MessageCount, 4);
  assert.equal(service.calls.filter(([, p]) => p.startsWith("/websocket/conn1/message/")).length, 0);
  const liveInStore = get(store).messagesByRequestId.up1.find((m) => m.ID === "m4");
  assert.equal(liveInStore.PayloadTruncated, true);
  assert.equal(liveInStore.PayloadSize, fullLive.length);

  // Selecting / copying m4 fetches the full payload on demand.
  const full = await store.loadFullMessage("up1", liveInStore);
  assert.equal(unb64(full.Payload), fullLive);
  assert.equal(service.calls.filter(([, p]) => p === "/websocket/conn1/message/m4").length, 1);
});

test("loadFullMessage handles failure with FULL_MESSAGE_FAILED and allows retry, and works on search matches", async () => {
  let failOnce = true;
  const fullBody = "SEARCH-HIT-" + "q".repeat(1024);
  const { service, store } = setup({
    conn: connection({ message_count: 1 }),
    messages: [],
    fullMessages: { m9: { ...message(9), payload: b64(fullBody) } },
  });
  const baseGet = service.client.get;
  service.client.get = async (path, query) => {
    if (path === "/websocket/conn1/message/m9" && failOnce) {
      failOnce = false;
      throw new TypeError("network blip");
    }
    return baseGet(path, query);
  };
  store.open("up1");
  const searchHit = toMessage({
    ...message(9),
    payload: b64("SEARCH-HIT"),
    payload_size: fullBody.length,
    payload_truncated: true,
  });

  await assert.rejects(store.loadFullMessage("up1", searchHit), /network blip/);
  assert.equal(get(store).messageReadsByRequestId.up1.m9.error, FULL_MESSAGE_FAILED);

  // Retry succeeds and caches the full search match.
  const loaded = await store.loadFullMessage("up1", searchHit);
  assert.equal(unb64(loaded.Payload), fullBody);
  assert.equal(get(store).messageReadsByRequestId.up1.m9.error, "");
  assert.equal(unb64(get(store).messageReadsByRequestId.up1.m9.message.Payload), fullBody);
});

test("older Marasi without message_count or payload_truncated keeps MessageCount null and never calls single-message route", async () => {
  const legacyConn = connection();
  delete legacyConn.message_count;
  const { service, store } = setup({
    conn: legacyConn,
    messages: [2, 1].map(message),
  });
  store.open("up1");
  await store.populate("up1");

  const state = get(store);
  assert.equal(state.connectionsByRequestId.up1.MessageCount, null);
  assert.equal(state.messagesByRequestId.up1[0].PayloadTruncated, false);
  assert.equal(state.messagesByRequestId.up1[0].PayloadSize, null);

  // Live arrival on older Marasi keeps MessageCount null and never triggers single-message fetch.
  store.onLiveEvents([{ message: toMessage(message(3)) }]);
  assert.equal(get(store).connectionsByRequestId.up1.MessageCount, null);
  assert.equal(get(store).messagesByRequestId.up1.length, 3);
  await store.loadFullMessage("up1", get(store).messagesByRequestId.up1[2]);
  assert.equal(service.calls.filter(([, p]) => p.startsWith("/websocket/conn1/message/")).length, 0);

  // Connection mapping from websocket.opened / websocket.closed also maps MessageCount (or null).
  assert.equal(toConnection(legacyConn).MessageCount, null);
  assert.equal(toConnection(connection({ message_count: 0 })).MessageCount, 0);
  assert.equal(toConnection(connection({ message_count: 42 })).MessageCount, 42);
});
