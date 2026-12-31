import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createRetryableRead, createRetryableRowMap } from "./reconnectRead.js";

const settle = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function reconnectBus() {
  const listeners = new Set();
  return {
    onReconnect: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit: () => {
      for (const fn of listeners) fn();
    },
    size: () => listeners.size,
  };
}

test("createRetryableRead recovers a failed read once on reconnect and never refetches an already-loaded pair", async () => {
  const bus = reconnectBus();
  const calls = [];
  let attempt = 0;
  const reader = createRetryableRead({
    read: async (id) => {
      calls.push(id);
      attempt++;
      if (attempt === 1) throw Object.assign(new Error("offline"), { code: "unreachable" });
      return { Request: { ID: id, Raw: "GET /ok" } };
    },
    onReconnect: bus.onReconnect,
  });

  reader.sync("p1");
  assert.deepEqual(get(reader), { value: undefined, loading: true, failed: false });
  await settle();
  assert.deepEqual(get(reader), { value: null, loading: false, failed: true });
  assert.deepEqual(calls, ["p1"]);

  // Reconnect retries once and loads the pair.
  bus.emit();
  assert.deepEqual(get(reader), { value: undefined, loading: true, failed: false });
  await settle();
  assert.equal(get(reader).value.Request.Raw, "GET /ok");
  assert.equal(get(reader).failed, false);
  assert.deepEqual(calls, ["p1", "p1"]);

  // Further reconnects do not refetch the loaded pair.
  bus.emit();
  await settle();
  assert.deepEqual(calls, ["p1", "p1"]);
  reader.destroy();
  assert.equal(bus.size(), 0);
});

test("createRetryableRead settles 404/null without looping on reconnect and preserves empty string values", async () => {
  const bus = reconnectBus();
  const calls = [];
  let mode = "offline";
  const reader = createRetryableRead({
    read: async (id) => {
      calls.push(id);
      if (mode === "offline") throw Object.assign(new Error("offline"), { code: "unreachable" });
      if (mode === "404-reject") throw Object.assign(new Error("not found"), { code: "not_found", status: 404 });
      if (mode === "404-null") return null;
      return "";
    },
    onReconnect: bus.onReconnect,
  });

  // Fails offline, then gets 404 rejection on reconnect -> settles cleanly without looping.
  reader.sync("p1");
  await settle();
  assert.equal(get(reader).failed, true);
  mode = "404-reject";
  bus.emit();
  await settle();
  assert.deepEqual(get(reader), { value: null, loading: false, failed: false });
  bus.emit();
  await settle();
  assert.deepEqual(calls, ["p1", "p1"]);

  // Null resolution (orNull) also settles as missing without retrying.
  mode = "404-null";
  reader.sync("p2");
  await settle();
  assert.deepEqual(get(reader), { value: null, loading: false, failed: false });
  bus.emit();
  await settle();
  assert.deepEqual(calls, ["p1", "p1", "p2"]);

  // Empty string (empty note) counts as loaded and does not refetch on reconnect.
  mode = "empty";
  reader.sync("p3");
  await settle();
  assert.deepEqual(get(reader), { value: "", loading: false, failed: false });
  bus.emit();
  await settle();
  assert.deepEqual(calls, ["p1", "p1", "p2", "p3"]);
  reader.destroy();
});

test("createRetryableRead respects canRetry (unsaved note guard), ignores stale retries on switch, and keeps value on key change", async () => {
  const bus = reconnectBus();
  const calls = [];
  let pending = deferred();
  let unsaved = false;
  const reader = createRetryableRead({
    read: (id) => {
      calls.push(id);
      return pending.promise;
    },
    onReconnect: bus.onReconnect,
    canRetry: () => !unsaved,
  });

  // Unsaved guard blocks reconnect retry even if a read was in flight.
  reader.sync("p1");
  unsaved = true;
  bus.emit();
  assert.deepEqual(calls, ["p1"]);

  // Resolve initial read, then change secondary key (e.g. Armory hasResponse): keeps current value while reloading.
  unsaved = false;
  pending.resolve({ Request: { ID: "p1" }, Response: null });
  await settle();
  const loadedValue = get(reader).value;
  pending = deferred();
  reader.sync("p1", { key: true });
  assert.equal(get(reader).value, loadedValue, "keeps existing value during key-driven reload");
  assert.equal(get(reader).loading, true);

  // Switch to p2 before p1's reload resolves: stale p1 answer is ignored.
  const stale = pending;
  pending = deferred();
  reader.sync("p2", { key: true });
  stale.resolve({ Request: { ID: "p1", Raw: "STALE" } });
  await settle();
  assert.equal(get(reader).value, undefined, "stale p1 answer ignored");
  pending.resolve({ Request: { ID: "p2", Raw: "FRESH" } });
  await settle();
  assert.equal(get(reader).value.Request.Raw, "FRESH");
  reader.destroy();
});

test("createRetryableRowMap retries only failed/in-flight rows on reconnect, skips loaded/seeded/404 rows, and supports manual retry", async () => {
  const bus = reconnectBus();
  const calls = [];
  let online = false;
  const map = createRetryableRowMap({
    read: async (id) => {
      calls.push(id);
      if (id === "ok") return { Request: { Number: 1 } };
      if (id === "gone") return null;
      if (id === "gone404") throw Object.assign(new Error("not found"), { code: "not_found", status: 404 });
      if (!online) throw Object.assign(new Error("offline"), { code: "unreachable" });
      return { Request: { Number: 2 } };
    },
    onReconnect: bus.onReconnect,
  });

  map.seed("seeded", { Request: { Number: 99 } });
  map.sync(["seeded", "ok", "gone", "gone404", "flaky"]);
  await settle();

  assert.equal(get(map).seeded.status, "loaded");
  assert.equal(get(map).ok.status, "loaded");
  assert.equal(get(map).gone.status, "missing");
  assert.equal(get(map).gone404.status, "missing");
  assert.equal(get(map).flaky.status, "failed");
  assert.deepEqual(calls, ["ok", "gone", "gone404", "flaky"]);

  // Manual retry while still offline stays failed.
  calls.length = 0;
  map.retry("flaky");
  await settle();
  assert.deepEqual(calls, ["flaky"]);
  assert.equal(get(map).flaky.status, "failed");

  // Reconnect retries ONLY flaky (not seeded, ok, gone, or gone404).
  calls.length = 0;
  online = true;
  bus.emit();
  await settle();
  assert.deepEqual(calls, ["flaky"]);
  assert.equal(get(map).flaky.status, "loaded");
  assert.equal(get(map).flaky.value.Request.Number, 2);

  // Subsequent reconnect does nothing.
  calls.length = 0;
  bus.emit();
  await settle();
  assert.deepEqual(calls, []);
  map.destroy();
  assert.equal(bus.size(), 0);
});
