// The fetch-based EventSource the app hands the service client: it reads
// GET /events as a fetch stream so it can send the password.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createFetchEventSource, DEFAULT_SSE_CONNECT_TIMEOUT_MS, DEFAULT_SSE_IDLE_TIMEOUT_MS } from "./sse.js";
import { timed } from "../testTime.js";

// A fake fetch answering with `status` and a body streamed as `chunks`; the
// stream stays open until end() unless `ends` is true.
function streamingFetch({ status = 200, chunks = [], ends = false } = {}) {
  const calls = [];
  let controller;
  const fetch = async (url, init = {}) => {
    calls.push({ url, headers: init.headers, signal: init.signal });
    const body = new ReadableStream({
      start(c) {
        controller = c;
        for (const chunk of chunks) c.enqueue(new TextEncoder().encode(chunk));
        if (ends) c.close();
        init.signal?.addEventListener("abort", () => {
          try {
            c.error(new DOMException("aborted", "AbortError"));
          } catch {}
        });
      },
    });
    return { ok: status >= 200 && status < 300, status, body };
  };
  return { fetch, calls, push: (text) => controller.enqueue(new TextEncoder().encode(text)), end: () => controller.close() };
}

// Resolves once `check()` holds, polling the event loop.
async function until(check) {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(check(), "condition never held");
}

test("named events are read across chunk boundaries, comments skipped", async () => {
  const http = streamingFetch({
    chunks: [": connected\n\n", "event: log.added\nda", 'ta: {"id":"l1"}\n', "\n: heartbeat\n\nevent: traffic.request\r", '\ndata: {"id":"t1"}\r\n\r\n'],
  });
  const EventSource = createFetchEventSource(http.fetch);
  const source = new EventSource("http://127.0.0.1:1/events", { headers: { Authorization: "Bearer pw" } });
  const got = [];
  let opened = false;
  source.onopen = () => (opened = true);
  source.addEventListener("log.added", (e) => got.push([e.type, e.data]));
  source.addEventListener("traffic.request", (e) => got.push([e.type, e.data]));

  await until(() => got.length === 2);
  assert.equal(opened, true);
  assert.deepEqual(got, [
    ["log.added", '{"id":"l1"}'],
    ["traffic.request", '{"id":"t1"}'],
  ]);
  assert.equal(http.calls[0].headers.Authorization, "Bearer pw");
  source.close();
});

test("a refused stream reports its status as an error", async () => {
  const http = streamingFetch({ status: 401, ends: true });
  const EventSource = createFetchEventSource(http.fetch);
  const source = new EventSource("http://127.0.0.1:1/events");
  const errors = [];
  source.onerror = (e) => errors.push(e.status);
  await until(() => errors.length === 1);
  assert.deepEqual(errors, [401]);
});

test("a stream the service ends reports an error, once", async () => {
  const http = streamingFetch({ chunks: [": connected\n\n"] });
  const EventSource = createFetchEventSource(http.fetch);
  const source = new EventSource("http://127.0.0.1:1/events");
  const errors = [];
  source.onerror = (e) => errors.push(e.status ?? null);
  await until(() => http.calls.length === 1);
  http.end();
  await until(() => errors.length === 1);
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(errors, [null]);
});

test("close() stops the stream without reporting an error", async () => {
  const http = streamingFetch({ chunks: [": connected\n\n"] });
  const EventSource = createFetchEventSource(http.fetch);
  const source = new EventSource("http://127.0.0.1:1/events");
  const errors = [];
  source.onerror = () => errors.push(true);
  await until(() => http.calls.length === 1);
  source.close();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(http.calls[0].signal.aborted, true);
  assert.deepEqual(errors, []);
});

test("an event's id is its lastEventId, kept on the source until the next id", async () => {
  const http = streamingFetch({
    chunks: ["event: log.added\nid: run.41\ndata: {}\n\n", 'event: stream.dropped\ndata: {"reason":"overflow"}\n\n'],
  });
  const EventSource = createFetchEventSource(http.fetch);
  const source = new EventSource("http://127.0.0.1:1/events");
  const got = [];
  source.addEventListener("log.added", (e) => got.push([e.type, e.lastEventId]));
  source.addEventListener("stream.dropped", (e) => got.push([e.type, e.lastEventId]));
  await until(() => got.length === 2);
  assert.deepEqual(got, [
    ["log.added", "run.41"],
    ["stream.dropped", "run.41"],
  ]);
  assert.equal(source.lastEventId, "run.41");
  source.close();
});

test("an event no listener wants still advances lastEventId", async () => {
  const http = streamingFetch({
    chunks: ["event: log.added\nid: run.7\ndata: {}\n\n", "event: traffic.request\nid: run.8\ndata: {}\n\n"],
  });
  const EventSource = createFetchEventSource(http.fetch);
  const source = new EventSource("http://127.0.0.1:1/events");
  const got = [];
  source.addEventListener("log.added", () => got.push(source.lastEventId));
  await until(() => source.lastEventId === "run.8");
  assert.deepEqual(got, ["run.7"]);
  source.close();
});

// Accept is a CORS-safelisted header, so beside the password it needs no
// preflight entry: Marasi's cached preflight (Allow-Headers "Authorization,
// Content-Type") still covers the stream.
test("the stream sends only the password and a safelisted Accept", async () => {
  const http = streamingFetch();
  const EventSource = createFetchEventSource(http.fetch);
  const source = new EventSource("http://127.0.0.1:1/events", { headers: { Authorization: "Bearer pw" } });

  await until(() => http.calls.length === 1);
  assert.deepEqual(http.calls[0].headers, { Accept: "text/event-stream", Authorization: "Bearer pw" });
  source.close();
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

timed("heartbeat comments reset the idle watchdog and keep a quiet stream alive", async () => {
  assert.equal(DEFAULT_SSE_IDLE_TIMEOUT_MS, 40_000);
  assert.equal(DEFAULT_SSE_CONNECT_TIMEOUT_MS, 15_000);

  const http = streamingFetch({ chunks: [": connected\n\n"] });
  const EventSource = createFetchEventSource(http.fetch, { idleTimeoutMs: 500 });
  const source = new EventSource("http://127.0.0.1:1/events");
  const errors = [];
  const got = [];
  let opened = false;
  source.onopen = () => (opened = true);
  source.onerror = (e) => errors.push(e);
  source.addEventListener("log.added", (e) => got.push(e.data));

  await delay(10);
  assert.equal(opened, true);

  // Push 5 heartbeats every 200 ms (1,000 ms total > 500 ms idleTimeoutMs).
  for (let i = 0; i < 5; i++) {
    await delay(200);
    http.push(": heartbeat\n\n");
  }
  assert.deepEqual(errors, []);

  // Stream is still alive and delivers real events after the quiet period.
  http.push('event: log.added\nid: r1.1\ndata: {"alive":true}\n\n');
  await delay(10);
  assert.deepEqual(got, ['{"alive":true}']);
  assert.deepEqual(errors, []);
  source.close();
});

timed("silence past idleTimeoutMs aborts the stream and fires onerror once", async () => {
  let cancelled = false;
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, signal: init.signal });
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(": connected\n\n"));
      },
      cancel() {
        cancelled = true;
      },
    });
    return { ok: true, status: 200, body };
  };

  const EventSource = createFetchEventSource(fetch);
  const source = new EventSource("http://127.0.0.1:1/events", { idleTimeoutMs: 400 });
  const errors = [];
  source.onerror = (e) => errors.push(e.status ?? null);

  // Still alive just before the deadline.
  await delay(350);
  assert.deepEqual(errors, []);
  assert.equal(calls[0].signal.aborted, false);

  // Cross the deadline: aborts fetch, cancels reader, fires onerror exactly once.
  await delay(100);
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(cancelled, true);
  assert.deepEqual(errors, [null]);

  // Waiting longer never fires a duplicate onerror.
  await delay(500);
  assert.deepEqual(errors, [null]);
});

timed("close() clears the idle watchdog timer cleanly", async () => {
  const http = streamingFetch({ chunks: [": connected\n\n"] });
  const EventSource = createFetchEventSource(http.fetch, { idleTimeoutMs: 300 });
  const source = new EventSource("http://127.0.0.1:1/events");
  const errors = [];
  source.onerror = (e) => errors.push(e);

  await delay(50);
  source.close();
  await delay(1_000);
  assert.equal(http.calls[0].signal.aborted, true);
  assert.deepEqual(errors, []);
});

timed("a stream that hangs before response headers aborts at connectTimeoutMs", async () => {
  let seenSignal = null;
  const fetch = (_url, init = {}) =>
    new Promise((_resolve, reject) => {
      seenSignal = init.signal;
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });

  const EventSource = createFetchEventSource(fetch, { connectTimeoutMs: 300, idleTimeoutMs: 1_000 });
  const source = new EventSource("http://127.0.0.1:1/events");
  const errors = [];
  source.onerror = (e) => errors.push(e.status ?? null);

  await delay(250);
  assert.deepEqual(errors, []);
  await delay(100);
  assert.equal(seenSignal?.aborted, true);
  assert.deepEqual(errors, [null]);
});
