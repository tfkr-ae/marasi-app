import { test } from "node:test";
import assert from "node:assert/strict";
import { createServiceClient } from "./client.js";
import { createRelayEventSource, createSwitchingEventSource, SERVICE_EVENTS_CHANNEL } from "./relayEventSource.js";

function fakeRelayBridge({ onSubscribe, onUnsubscribe } = {}) {
  const subscribed = [];
  const unsubscribed = [];
  const listeners = new Map();
  const subscribe = async (subId, url, password, lastEventId) => {
    const call = { subId, url, password, lastEventId };
    subscribed.push(call);
    if (onSubscribe) return onSubscribe(call);
  };
  const unsubscribe = async (subId) => {
    unsubscribed.push(subId);
    if (onUnsubscribe) return onUnsubscribe(subId);
  };
  const onEvent = (name, callback) => {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(callback);
    return () => listeners.get(name)?.delete(callback);
  };
  const emit = (msg) => {
    for (const cb of [...(listeners.get(SERVICE_EVENTS_CHANNEL) ?? [])]) cb(msg);
  };
  const listenerCount = () => listeners.get(SERVICE_EVENTS_CHANNEL)?.size ?? 0;
  return { subscribe, unsubscribe, onEvent, subscribed, unsubscribed, emit, listenerCount };
}

async function flush() {
  await new Promise((resolve) => setImmediate(resolve));
}

test("RelayEventSource parses url, password, and last_event_id and preserves FetchEventSource contract", async () => {
  const bridge = fakeRelayBridge();
  const EventSource = createRelayEventSource(bridge);

  const source = new EventSource("http://127.0.0.1:51391/events?websocket_payload_prefix=512&last_event_id=run.41", {
    headers: { Authorization: "Bearer s3cret" },
  });
  let opened = 0;
  const got = [];
  source.onopen = () => opened++;
  source.addEventListener("log.added", (e) => got.push([e.type, e.data, e.lastEventId]));
  source.addEventListener("stream.dropped", (e) => got.push([e.type, e.data, e.lastEventId]));

  await flush();
  assert.equal(bridge.subscribed.length, 1);
  const { subId, url, password, lastEventId } = bridge.subscribed[0];
  assert.equal(url, "http://127.0.0.1:51391/events?websocket_payload_prefix=512");
  assert.equal(password, "s3cret");
  assert.equal(lastEventId, "run.41");
  assert.equal(bridge.listenerCount(), 1);

  bridge.emit({ subId, kind: "open" });
  bridge.emit({ subId, kind: "frame", type: "log.added", data: '{"id":"l1"}', lastEventId: "run.42" });
  // Unsubscribed event still advances lastEventId.
  bridge.emit({ subId, kind: "frame", type: "traffic.request", data: "{}", lastEventId: "run.43" });
  // Id-less frame carries the stream's lastEventId.
  bridge.emit({ subId, kind: "frame", type: "stream.dropped", data: '{"reason":"overflow"}', lastEventId: "run.43" });

  assert.equal(opened, 1);
  assert.equal(source.lastEventId, "run.43");
  assert.deepEqual(got, [
    ["log.added", '{"id":"l1"}', "run.42"],
    ["stream.dropped", '{"reason":"overflow"}', "run.43"],
  ]);

  let errored = 0;
  source.onerror = () => errored++;
  source.close();
  await flush();

  assert.equal(errored, 0);
  assert.deepEqual(bridge.unsubscribed, [subId]);
  assert.equal(bridge.listenerCount(), 0);
  // Stale IPC events after close are ignored.
  bridge.emit({ subId, kind: "frame", type: "log.added", data: '{"id":"stale"}', lastEventId: "run.44" });
  assert.equal(got.length, 2);
});

test("RelayEventSource reports error status once and handles subscribe rejection", async () => {
  const bridge = fakeRelayBridge();
  const EventSource = createRelayEventSource(bridge);

  const s1 = new EventSource("http://127.0.0.1:51391/events");
  const errors1 = [];
  s1.onerror = (e) => errors1.push(e.status);
  await flush();
  assert.equal(bridge.subscribed[0].password, "");
  bridge.emit({ subId: bridge.subscribed[0].subId, kind: "error", status: 401 });
  bridge.emit({ subId: bridge.subscribed[0].subId, kind: "error", status: 500 });
  assert.deepEqual(errors1, [401]);
  assert.equal(bridge.listenerCount(), 0);

  const failing = fakeRelayBridge({
    onSubscribe: async () => {
      throw new Error("relay unavailable");
    },
  });
  const FailingSource = createRelayEventSource(failing);
  const s2 = new FailingSource("http://127.0.0.1:51391/events");
  const errors2 = [];
  s2.onerror = (e) => errors2.push(e.status);
  await flush();
  assert.deepEqual(errors2, [null]);
  assert.equal(failing.listenerCount(), 0);
});

test("RelayEventSource serializes subscribe/unsubscribe and skips IPC on synchronous close", async () => {
  const order = [];
  let releaseFirst;
  const bridge = fakeRelayBridge({
    onSubscribe: async ({ subId }) => {
      order.push(`sub:${subId}`);
      if (order.length === 1) await new Promise((r) => (releaseFirst = r));
    },
    onUnsubscribe: async (subId) => {
      order.push(`unsub:${subId}`);
    },
  });
  const EventSource = createRelayEventSource(bridge);

  // Synchronous close before microtask: no IPC calls at all.
  const skipped = new EventSource("http://127.0.0.1:51391/events");
  skipped.close();
  await flush();
  assert.deepEqual(order, []);

  // Close while first subscribe is in flight, then open a second stream.
  const first = new EventSource("http://127.0.0.1:51391/events");
  await flush();
  first.close();
  const second = new EventSource("http://127.0.0.1:51391/events");
  releaseFirst();
  await flush();

  assert.deepEqual(order, [`sub:${first.subId}`, `unsub:${first.subId}`, `sub:${second.subId}`]);
  second.close();
  await flush();
});

test("RelayEventSource integrates cleanly with createServiceClient for live events, reset, and resume", async () => {
  const bridge = fakeRelayBridge();
  const client = createServiceClient({
    fetch: async () => {
      throw new Error("unexpected fetch");
    },
    EventSource: createRelayEventSource(bridge),
  });
  client.use({ url: "http://127.0.0.1:51391", password: "pw" });

  const logs = [];
  const drops = [];
  const resets = [];
  let opens = 0;
  client.on("log.added", (log) => logs.push(log));
  client.on("stream.open", () => opens++);

  client.openEvents({ onDrop: (d) => drops.push(d), onReset: (r) => resets.push(r) });
  await flush();
  const firstId = bridge.subscribed[0].subId;
  bridge.emit({ subId: firstId, kind: "open" });
  bridge.emit({ subId: firstId, kind: "frame", type: "log.added", data: '{"id":"l1"}', lastEventId: "r1.10" });
  bridge.emit({ subId: firstId, kind: "error", status: 0 });

  assert.equal(opens, 1);
  assert.deepEqual(logs, [{ id: "l1" }]);
  assert.deepEqual(drops, [{ status: null }]);

  client.openEvents({ resume: true, onDrop: (d) => drops.push(d), onReset: (r) => resets.push(r) });
  await flush();
  assert.equal(bridge.subscribed[1].lastEventId, "r1.10");
  const secondId = bridge.subscribed[1].subId;
  bridge.emit({ subId: secondId, kind: "open" });
  bridge.emit({ subId: secondId, kind: "frame", type: "stream.reset", data: '{"reason":"expired"}', lastEventId: "r1.99" });

  assert.equal(opens, 2);
  assert.deepEqual(resets, ["expired"]);

  client.closeEvents();
  await flush();
  assert.deepEqual(bridge.unsubscribed, [secondId]);
});

test("createSwitchingEventSource picks RelayEventSource on desktop and FetchEventSource otherwise", async () => {
  const created = [];
  class FakeRelay {
    constructor(url, opts) {
      this.url = url;
      this.opts = opts;
      this.lastEventId = "relay.1";
      this.closed = false;
      this.listeners = new Map();
      created.push(["relay", this]);
    }
    addEventListener(type, fn) {
      this.listeners.set(type, fn);
    }
    close() {
      this.closed = true;
    }
  }
  class FakeFetch {
    constructor(url, opts) {
      this.url = url;
      this.opts = opts;
      this.lastEventId = "fetch.1";
      this.closed = false;
      this.listeners = new Map();
      created.push(["fetch", this]);
    }
    addEventListener(type, fn) {
      this.listeners.set(type, fn);
    }
    close() {
      this.closed = true;
    }
  }

  let relayCalls = 0;
  const DesktopSource = createSwitchingEventSource({
    shouldRelay: async () => {
      relayCalls++;
      return true;
    },
    RelayEventSource: FakeRelay,
    FetchEventSource: FakeFetch,
  });

  const s1 = new DesktopSource("http://127.0.0.1:9/events", { headers: { Authorization: "Bearer pw" } });
  const events = [];
  s1.addEventListener("log.added", (e) => events.push(e));
  await flush();
  assert.equal(created.length, 1);
  assert.equal(created[0][0], "relay");
  assert.equal(s1.lastEventId, "relay.1");
  created[0][1].listeners.get("log.added")({ type: "log.added", data: "{}", lastEventId: "relay.1" });
  assert.equal(events.length, 1);
  s1.close();
  assert.equal(created[0][1].closed, true);

  // Second open uses the cached mode synchronously without asking Go again.
  const s2 = new DesktopSource("http://127.0.0.1:9/events");
  assert.equal(relayCalls, 1);
  assert.equal(created.length, 2);
  assert.equal(created[1][0], "relay");
  s2.close();

  // Falling back when shouldRelay rejects picks FetchEventSource.
  const FallbackSource = createSwitchingEventSource({
    shouldRelay: async () => {
      throw new Error("no bindings");
    },
    RelayEventSource: FakeRelay,
    FetchEventSource: FakeFetch,
  });
  const s3 = new FallbackSource("http://127.0.0.1:9/events");
  await flush();
  assert.equal(created[2][0], "fetch");
  assert.equal(s3.lastEventId, "fetch.1");
  s3.close();
});

test("createSwitchingEventSource falls back to FetchEventSource when the Go relay reports desktop-only", async () => {
  const bridge = fakeRelayBridge({
    onSubscribe: async () => {
      throw new Error("shared service event relay is only available in desktop windows");
    },
  });
  const fetched = [];
  class FakeFetch {
    constructor(url, opts) {
      this.url = url;
      this.opts = opts;
      this.lastEventId = "fetch.0";
      this.listeners = new Map();
      fetched.push(this);
    }
    addEventListener(type, fn) {
      this.listeners.set(type, fn);
    }
    close() {
      this.closed = true;
    }
  }
  const Switching = createSwitchingEventSource({
    shouldRelay: async () => true,
    RelayEventSource: createRelayEventSource(bridge),
    FetchEventSource: FakeFetch,
  });

  const s1 = new Switching("http://127.0.0.1:9/events", { headers: { Authorization: "Bearer pw" } });
  let errors = 0;
  let opens = 0;
  const seen = [];
  s1.onerror = () => errors++;
  s1.onopen = () => opens++;
  s1.addEventListener("rig.added", (e) => seen.push(e.data));
  await flush();
  await flush();

  assert.equal(errors, 0);
  assert.equal(bridge.subscribed.length, 1);
  assert.equal(fetched.length, 1);
  fetched[0].onopen?.({ type: "open" });
  fetched[0].listeners.get("rig.added")({ type: "rig.added", data: '{"id":"r1"}', lastEventId: "run.1" });
  assert.equal(opens, 1);
  assert.deepEqual(seen, ['{"id":"r1"}']);
  s1.close();

  // Subsequent opens go straight to FetchEventSource without re-probing Go.
  const s2 = new Switching("http://127.0.0.1:9/events");
  assert.equal(bridge.subscribed.length, 1);
  assert.equal(fetched.length, 2);
  s2.close();
});
