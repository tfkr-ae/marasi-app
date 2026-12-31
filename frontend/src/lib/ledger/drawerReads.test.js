import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createDetailsCache } from "./detailsCache.js";
import { createLedgerDrawerReads } from "./drawerReads.js";

const settle = () => new Promise((resolve) => setImmediate(resolve));

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeHarness({ getDetails, getNote, getMetadata } = {}) {
  const listeners = new Set();
  const calls = { details: [], note: [], metadata: [] };
  const rows = [
    { ID: "p1", StatusCode: 200, Length: 10, Metadata: {} },
    { ID: "p2", StatusCode: 200, Length: 10, Metadata: { has_note: 1 } },
  ];
  const store = {
    getDetails: (id, opts) => {
      calls.details.push(id);
      return getDetails ? getDetails(id, opts) : Promise.resolve({ Request: { ID: id, Raw: `GET /${id}` }, Response: { Raw: "200" }, Note: "" });
    },
    rowAt: (id, offset) => rows[rows.findIndex((r) => r.ID === id) + offset],
    getNote: (id) => {
      calls.note.push(id);
      return getNote ? getNote(id) : Promise.resolve("");
    },
    getMetadata: (id) => {
      calls.metadata.push(id);
      return getMetadata ? getMetadata(id) : Promise.resolve({ ok: true });
    },
  };
  const cache = createDetailsCache();
  const reads = createLedgerDrawerReads({
    store,
    cache,
    onReconnect: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  });
  return {
    rows,
    calls,
    cache,
    reads,
    emitReconnect() {
      for (const fn of listeners) fn();
    },
    listenerCount: () => listeners.size,
  };
}

test("failed getDetails settles to error state, retries once on reconnect, and never refetches once loaded", async (t) => {
  t.mock.method(console, "error", () => {});
  let attempt = 0;
  const h = makeHarness({
    getDetails: async (id) => {
      attempt++;
      if (attempt === 1) throw Object.assign(new Error("Couldn't reach 127.0.0.1"), { code: "unreachable" });
      return { Request: { ID: id, Raw: "GET /recovered" }, Response: { Raw: "HTTP/1.1 200 OK" }, Note: "from details" };
    },
  });

  h.reads.sync({ pair: h.rows[0], pane: null, isNarrow: false });
  assert.equal(get(h.reads).details, undefined, "loading initially");
  await settle();
  assert.equal(get(h.reads).details, null, "shows error state after drop");
  assert.equal(get(h.reads).note, null, "note reflects failed details read");
  assert.deepEqual(h.calls.details, ["p1"]);
  assert.deepEqual(h.calls.note, [], "no extra getNote round trip when has_note != 1");

  // Reconnect retries once and populates both details and note.
  h.emitReconnect();
  assert.equal(get(h.reads).details, undefined, "loading while retrying");
  await settle();
  assert.equal(get(h.reads).details.Request.Raw, "GET /recovered");
  assert.equal(get(h.reads).note, "from details");
  assert.deepEqual(h.calls.details, ["p1", "p1"]);
  assert.deepEqual(h.calls.note, []);

  // Subsequent reconnects do not refetch the already-loaded pair.
  h.emitReconnect();
  await settle();
  assert.deepEqual(h.calls.details, ["p1", "p1"]);
  assert.deepEqual(h.calls.note, []);
  h.reads.destroy();
});

test("already-loaded pair does not refetch on reconnect, while failed note retries without clobbering unsaved edits", async (t) => {
  t.mock.method(console, "error", () => {});
  let noteAttempts = 0;
  const h = makeHarness({
    getNote: async () => {
      noteAttempts++;
      if (noteAttempts === 1) throw Object.assign(new Error("offline"), { code: "unreachable" });
      return "recovered note";
    },
  });

  // p2 has has_note: 1; details loads, getNote fails.
  h.reads.sync({ pair: h.rows[1], pane: "note", isNarrow: false });
  await settle();
  assert.ok(get(h.reads).details, "details loaded");
  assert.equal(get(h.reads).note, null, "note failed");
  assert.deepEqual(h.calls.details, ["p2"]);
  assert.deepEqual(h.calls.note, ["p2"]);

  // Reconnect retries only the failed note, not the already-loaded details.
  h.emitReconnect();
  await settle();
  assert.equal(get(h.reads).note, "recovered note");
  assert.deepEqual(h.calls.details, ["p2"], "details not refetched");
  assert.deepEqual(h.calls.note, ["p2", "p2"], "note retried once");

  // User edits the note without saving yet; another reconnect must not clobber it.
  h.reads.setNoteEdit("p2", "unsaved local draft");
  h.reads.setNoteStatus("unsaved");
  h.emitReconnect();
  await settle();
  assert.equal(get(h.reads).note, "unsaved local draft");
  assert.equal(get(h.reads).noteStatus, "unsaved");
  assert.deepEqual(h.calls.note, ["p2", "p2"]);
  h.reads.destroy();
});

test("unsaved note is preserved even when a failed details read retries on reconnect", async (t) => {
  t.mock.method(console, "error", () => {});
  let detailsAttempt = 0;
  const h = makeHarness({
    getDetails: async (id) => {
      detailsAttempt++;
      if (detailsAttempt === 1) throw Object.assign(new Error("offline"), { code: "unreachable" });
      return { Request: { ID: id, Raw: "GET /p2" }, Response: { Raw: "200" }, Note: "server note" };
    },
    getNote: async () => "server note",
  });

  // Details fails while note succeeds, then user starts editing the note.
  h.reads.sync({ pair: h.rows[1], pane: "note", isNarrow: false });
  await settle();
  assert.equal(get(h.reads).details, null);
  assert.equal(get(h.reads).note, "server note");
  h.reads.setNoteEdit("p2", "user typed draft");
  h.reads.setNoteStatus("unsaved");

  // Reconnect retries details, which succeeds, while keeping the unsaved note intact.
  h.emitReconnect();
  await settle();
  assert.equal(get(h.reads).details.Request.Raw, "GET /p2");
  assert.equal(get(h.reads).note, "user typed draft");
  assert.equal(get(h.reads).noteVersion, 0);
  h.reads.destroy();
});

test("deleted/404 pair settles cleanly after a single retry without looping", async (t) => {
  t.mock.method(console, "error", () => {});
  let attempt = 0;
  const h = makeHarness({
    getDetails: async () => {
      attempt++;
      if (attempt === 1) throw Object.assign(new Error("offline"), { code: "unreachable" });
      return null; // 404 (orNull)
    },
  });

  h.reads.sync({ pair: h.rows[0], pane: null, isNarrow: false });
  await settle();
  assert.equal(get(h.reads).details, null);

  // First reconnect retries once, receives 404/null, and settles.
  h.emitReconnect();
  await settle();
  assert.equal(get(h.reads).details, null);
  assert.deepEqual(h.calls.details, ["p1", "p1"]);

  // Subsequent reconnects do not loop.
  h.emitReconnect();
  h.emitReconnect();
  await settle();
  assert.deepEqual(h.calls.details, ["p1", "p1"]);
  h.reads.destroy();
});

test("switching rows mid-retry ignores the stale retry and loads the new row", async (t) => {
  t.mock.method(console, "error", () => {});
  const pendingRetry = deferred();
  let p1Calls = 0;
  const h = makeHarness({
    getDetails: (id, { signal } = {}) => {
      if (id === "p1") {
        p1Calls++;
        if (p1Calls === 1) return Promise.reject(Object.assign(new Error("offline"), { code: "unreachable" }));
        signal?.addEventListener("abort", () => pendingRetry.reject(Object.assign(new Error("aborted"), { code: "aborted" })));
        return pendingRetry.promise;
      }
      return Promise.resolve({ Request: { ID: id, Raw: "GET /p2" }, Response: { Raw: "200" }, Note: "" });
    },
  });

  h.reads.sync({ pair: h.rows[0], pane: null, isNarrow: false });
  await settle();
  assert.equal(get(h.reads).details, null);

  // Reconnect begins retry for p1; user switches to p2 before it lands.
  h.emitReconnect();
  h.reads.sync({ pair: h.rows[1], pane: null, isNarrow: false });
  pendingRetry.resolve({ Request: { ID: "p1", Raw: "STALE" }, Response: { Raw: "" }, Note: "" });
  await settle();

  assert.equal(get(h.reads).details.Request.ID, "p2");
  assert.equal(get(h.reads).details.Request.Raw, "GET /p2");
  h.reads.destroy();
});

test("open metadata pane retries a failed read on reconnect and cleans up listeners on destroy", async (t) => {
  t.mock.method(console, "error", () => {});
  let metaAttempts = 0;
  const h = makeHarness({
    getMetadata: async () => {
      metaAttempts++;
      if (metaAttempts === 1) throw Object.assign(new Error("offline"), { code: "unreachable" });
      return { source: "proxy" };
    },
  });

  h.reads.sync({ pair: h.rows[0], pane: "metadata", isNarrow: false });
  await settle();
  assert.equal(get(h.reads).metadata, "{}");
  assert.deepEqual(h.calls.metadata, ["p1"]);

  h.emitReconnect();
  await settle();
  assert.match(get(h.reads).metadata, /"source": "proxy"/);
  assert.deepEqual(h.calls.metadata, ["p1", "p1"]);

  // Already loaded metadata is not refetched on further reconnects.
  h.emitReconnect();
  await settle();
  assert.deepEqual(h.calls.metadata, ["p1", "p1"]);

  assert.equal(h.listenerCount(), 1);
  h.reads.destroy();
  assert.equal(h.listenerCount(), 0);
});
