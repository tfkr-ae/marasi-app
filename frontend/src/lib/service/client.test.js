// The service client: the one module that calls the Marasi control API. It
// runs here against a fake fetch and a fake EventSource-like constructor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServiceClient, WEBSOCKET_PAYLOAD_PREFIX } from "./client.js";
import { isAborted, isSuperseded } from "./errors.js";
import { codeIDs } from "../errorCodes.js";
import { pendingLaunchIDs } from "../launchPending.js";
import { isCheckpointGone } from "../checkpointHeld.js";

// A fake fetch that records each request and answers from `respond`, which
// gets {method, url, headers, body} and returns {status, body, contentType}.
function fakeFetch(respond = () => ({ status: 200, body: {} })) {
  const requests = [];
  const fetch = async (url, init = {}) => {
    const request = {
      method: init.method ?? "GET",
      url: String(url),
      headers: { ...(init.headers ?? {}) },
      body: init.body,
    };
    requests.push(request);
    const answer = respond(request);
    const text =
      answer.body === undefined ? "" : typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body);
    const contentType =
      answer.contentType ?? (typeof answer.body === "string" ? "text/plain; charset=utf-8" : "application/json");
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      headers: { get: (name) => (name.toLowerCase() === "content-type" ? contentType : null) },
      text: async () => text,
      arrayBuffer: async () => (answer.bytes ?? new TextEncoder().encode(text)).buffer,
    };
  };
  return { fetch, requests };
}

// A fake fetch that hangs until its signal aborts, recording the signal it got.
function hangingFetch() {
  const seen = { signal: null };
  const fetch = (_url, init) =>
    new Promise((_, reject) => {
      seen.signal = init.signal;
      seen.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  return { fetch, seen };
}

// A fake EventSource-like constructor: each instance is kept in `sources`,
// and the test plays the service with emit(), open() and drop().
function fakeEventSource() {
  const sources = [];
  class FakeEventSource {
    constructor(url, options = {}) {
      this.url = url;
      this.headers = options.headers ?? {};
      this.listeners = new Map();
      this.closed = false;
      this.onopen = null;
      this.onerror = null;
      this.lastEventId = "";
      sources.push(this);
    }
    addEventListener(type, listener) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
    close() {
      this.closed = true;
    }
    open() {
      this.onopen?.({ type: "open" });
    }
    // `id` is the event's SSE id; without one the last id stays, as in a
    // real EventSource.
    emit(type, data, id) {
      if (id !== undefined) this.lastEventId = id;
      const lastEventId = this.lastEventId;
      for (const listener of this.listeners.get(type) ?? []) listener({ type, data: JSON.stringify(data), lastEventId });
    }
    drop(detail = {}) {
      this.onerror?.({ type: "error", ...detail });
    }
  }
  return { EventSource: FakeEventSource, sources };
}

function setup(respond) {
  const http = fakeFetch(respond);
  const events = fakeEventSource();
  const client = createServiceClient({ fetch: http.fetch, EventSource: events.EventSource });
  return { client, http, events };
}

test("a call sends the connection's password as a bearer token", async () => {
  const { client, http } = setup(() => ({ status: 200, body: { pairs: 3 } }));
  client.use({ url: "http://127.0.0.1:51391", password: "s3cret" });

  const dashboard = await client.get("/dashboard");

  assert.deepEqual(dashboard, { pairs: 3 });
  assert.equal(http.requests[0].url, "http://127.0.0.1:51391/dashboard");
  assert.equal(http.requests[0].headers.Authorization, "Bearer s3cret");
});

test("a connection with no password sends no Authorization header", async () => {
  const { client, http } = setup();
  client.use({ url: "http://127.0.0.1:51391", password: "" });

  await client.get("/service/status");

  assert.equal("Authorization" in http.requests[0].headers, false);
});

// Marasi answers a preflight with Access-Control-Allow-Headers
// "Authorization, Content-Type" and caches it per URL for 10 minutes. A
// call that sends any other header would miss that cached answer.
test("calls send no header beyond Authorization and Content-Type", async () => {
  const { client, http, events } = setup();
  client.use({ url: "http://127.0.0.1:51391", password: "pw" });

  await client.get("/dashboard", { query: { a: 1 } });
  await client.request("POST", "/note", { body: { text: "n" } });
  await client.request("POST", "/finding/f1/artifact", { raw: new Uint8Array([1]), contentType: "image/png" });
  client.openEvents();

  const sent = [...http.requests.map((r) => r.headers), events.sources[0].headers];
  for (const headers of sent) {
    for (const name of Object.keys(headers)) assert.ok(["Authorization", "Content-Type"].includes(name), `sent ${name}`);
  }
});

// Each refusal rejects with the error the frontend's helpers already read.
async function refusal(method, path, answer) {
  const { client } = setup(() => answer);
  client.use({ url: "http://127.0.0.1:51391", password: "pw" });
  return client.request(method, path).then(
    () => assert.fail(`${method} ${path} resolved`),
    (err) => err,
  );
}

test("a call sends the headers its caller adds, and GETs that differ in them don't share a fetch", async () => {
  const { fetch, requests } = fakeFetch();
  const client = createServiceClient({ fetch, EventSource: fakeEventSource().EventSource });
  client.use({ url: "http://127.0.0.1:9000", password: "secret" });
  await client.post("/extensions/e1/enable", { enabled: true }, undefined, { headers: { "X-Marasi-Project-Token": "r.1" } });
  assert.deepEqual(requests[0].headers, { "X-Marasi-Project-Token": "r.1", Authorization: "Bearer secret", "Content-Type": "application/json" });

  const as = (token) => client.get("/extensions", undefined, { headers: { "X-Marasi-Project-Token": token } });
  await Promise.all([as("r.1"), as("r.1"), as("r.2"), client.get("/extensions")]);
  assert.equal(requests.length, 4);
});

test("a pending launch refusal names its pairs for launchPending", async () => {
  const err = await refusal("DELETE", "/launchpad/lp1", {
    status: 409,
    body: { error: "launch_pending", request_ids: ["p1", "p2"] },
  });
  assert.deepEqual(pendingLaunchIDs(err), ["p1", "p2"]);
  assert.equal(err.status, 409);
});

test("an incomplete selection names the jobs it waits on", async () => {
  const err = await refusal("POST", "/traffic/bulk/highlight", {
    status: 409,
    body: { error: "selection_incomplete", jobs: ["traffic_index"] },
  });
  assert.deepEqual(codeIDs(err, "selection_incomplete"), ["traffic_index"]);
});

test("a project another instance holds reads as project_locked", async () => {
  const err = await refusal("POST", "/project/open", { status: 409, body: { error: "project_already_open" } });
  assert.deepEqual(codeIDs(err, "project_locked"), []);
});

test("a Checkpoint item already resolved reads as checkpoint_gone", async () => {
  for (const action of ["forward", "drop"]) {
    const err = await refusal("POST", `/checkpoint/c1/${action}`, { status: 404, body: { error: "not_found" } });
    assert.equal(isCheckpointGone(err), true, action);
    assert.deepEqual(codeIDs(err, "checkpoint_gone"), ["c1"]);
  }
  const other = await refusal("GET", "/traffic/t1", { status: 404, body: { error: "not_found" } });
  assert.equal(isCheckpointGone(other), false);
});

test("unlinking an entry no longer in the launchpad reads as not_linked", async () => {
  const err = await refusal("DELETE", "/launchpad/lp1/link/r1", { status: 404, body: { error: "not_found" } });
  assert.deepEqual(codeIDs(err, "not_linked"), []);
});

test("moving entries no longer in the source launchpad reads as not_linked", async () => {
  const err = await refusal("POST", "/launchpad/lp1/move", { status: 404, body: { error: "not_found" } });
  assert.deepEqual(codeIDs(err, "not_linked"), []);
});

test("a refusal's message is kept as its cause", async () => {
  const err = await refusal("POST", "/listener/start", {
    status: 409,
    body: { error: "listener_unavailable", message: "address already in use" },
  });
  assert.deepEqual(codeIDs(err, "listener_unavailable"), []);
  assert.match(String(err), /address already in use/);
});

test("a refused password is an unauthorized error with its status", async () => {
  const err = await refusal("GET", "/service/status", {
    status: 401,
    body: { error: "unauthorized", message: "send the control password as Authorization: Bearer" },
  });
  assert.equal(err.code, "unauthorized");
  assert.equal(err.status, 401);
});

test("a non-JSON refusal is a generic coded error carrying the status", async () => {
  const err = await refusal("GET", "/no-such-route", { status: 404, body: "404 page not found" });
  assert.equal(err.code, "http_error");
  assert.equal(err.status, 404);
  assert.deepEqual(codeIDs(err, "http_error"), []);
  assert.match(String(err), /404/);
});

test("an event on the stream reaches the handlers registered for its name", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:51391", password: "pw" });
  const logs = [];
  const responses = [];
  client.on("log.added", (log) => logs.push(log));
  client.openEvents();
  // A store that registers after the stream opened still gets its events.
  client.on("traffic.response", (response) => responses.push(response));
  const [source] = events.sources;

  source.emit("log.added", { id: "l1", level: "INFO", message: "hello" });
  source.emit("traffic.response", { id: "t1", status_code: 200 });
  source.emit("traffic.request", { id: "t2" });

  assert.deepEqual(logs, [{ id: "l1", level: "INFO", message: "hello" }]);
  assert.deepEqual(responses, [{ id: "t1", status_code: 200 }]);
});

test("stream.open reaches its handlers each time the stream opens, a resume too", () => {
  const { EventSource, sources } = fakeEventSource();
  const client = createServiceClient({ fetch: fakeFetch().fetch, EventSource });
  client.use({ url: "http://127.0.0.1:9000", password: "" });
  let opened = 0;
  client.on("stream.open", () => opened++);
  client.openEvents();
  sources[0].open();
  client.openEvents({ resume: true });
  assert.equal(opened, 1);
  sources[1].open();
  assert.equal(opened, 2);
});

test("an unsubscribed handler gets no more events", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:51391", password: "pw" });
  const got = [];
  const stop = client.on("log.added", (log) => got.push(log.id));
  client.openEvents();
  events.sources[0].emit("log.added", { id: "a" });
  stop();
  events.sources[0].emit("log.added", { id: "b" });
  assert.deepEqual(got, ["a"]);
});

test("a handler that throws doesn't keep the event from the others", (t) => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:51391", password: "pw" });
  const got = [];
  t.mock.method(console, "error", () => {});
  client.on("log.added", () => {
    throw new Error("broken store");
  });
  client.on("log.added", (log) => got.push(log.id));
  client.openEvents();
  events.sources[0].emit("log.added", { id: "a" });
  assert.deepEqual(got, ["a"]);
});

test("the event stream is opened with the password and websocket_payload_prefix", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:51391", password: "pw" });
  client.openEvents();
  assert.equal(events.sources[0].url, `http://127.0.0.1:51391/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}`);
  assert.equal(events.sources[0].headers.Authorization, "Bearer pw");
});

test("a dropped stream is reported once, with the refusal's status", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:51391", password: "pw" });
  const opened = [];
  const drops = [];
  client.openEvents({ onOpen: () => opened.push(true), onDrop: (drop) => drops.push(drop) });
  const [source] = events.sources;
  source.open();
  source.drop({ status: 401 });
  source.drop();

  assert.deepEqual(opened, [true]);
  assert.deepEqual(drops, [{ status: 401 }]);
  assert.equal(source.closed, true);
});

test("closing the stream on purpose reports no drop", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:51391", password: "pw" });
  const drops = [];
  client.openEvents({ onDrop: (drop) => drops.push(drop) });
  client.closeEvents();
  events.sources[0].drop();
  assert.deepEqual(drops, []);
  assert.equal(events.sources[0].closed, true);
});

test("raw bytes go as the body with their own content type", async () => {
  const { client, http } = setup(() => ({ status: 200, body: { id: "a1" } }));
  client.use({ url: "http://127.0.0.1:9", password: "pw" });
  const bytes = new Uint8Array([1, 2, 3]);

  const answer = await client.request("POST", "/finding/f1/artifact", {
    query: { filename: "shot.png" },
    raw: bytes,
    contentType: "image/png",
  });

  assert.deepEqual(answer, { id: "a1" });
  const sent = http.requests[0];
  assert.equal(sent.url, "http://127.0.0.1:9/finding/f1/artifact?filename=shot.png");
  assert.equal(sent.body, bytes);
  assert.equal(sent.headers["Content-Type"], "image/png");
  assert.equal(sent.headers.Authorization, "Bearer pw");
});

test("an answer read as bytes resolves to the raw bytes", async () => {
  const { client } = setup(() => ({ status: 200, contentType: "application/octet-stream", body: "", bytes: new Uint8Array([0, 255, 7]) }));
  client.use({ url: "http://127.0.0.1:9" });

  const bytes = await client.request("GET", "/artifact/a1/content", { as: "bytes" });

  assert.deepEqual([...bytes], [0, 255, 7]);
});

test("a refusal of a bytes call is still a coded error", async () => {
  const { client } = setup(() => ({ status: 400, body: { error: "invalid_report_request", message: "bad template" } }));
  client.use({ url: "http://127.0.0.1:9" });

  await assert.rejects(client.request("POST", "/report", { body: {}, as: "bytes" }), (err) => {
    assert.match(String(err), /invalid_report_request/);
    return true;
  });
});

test("held writes are refused before they reach the service, and reads and service routes still go", async () => {
  const { client, http } = setup();
  client.use({ url: "http://127.0.0.1:51391", password: "" });
  client.holdWrites(true);

  await assert.rejects(client.post("/finding", { title: "x" }), (err) => codeIDs(err, "project_changed") !== null);
  await client.get("/traffic");
  await client.post("/service/control-listener/update", {});
  assert.deepEqual(
    http.requests.map((r) => `${r.method} ${new URL(r.url).pathname}`),
    ["GET /traffic", "POST /service/control-listener/update"],
  );

  client.holdWrites(false);
  await client.post("/finding", { title: "x" });
  assert.equal(http.requests.at(-1).method, "POST");
});

test("a resumed stream asks for the events after the last id it saw", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:52001", password: "pw" });
  client.on("log.added", () => {});
  client.openEvents();
  events.sources[0].emit("log.added", {}, "run.40");
  events.sources[0].emit("traffic.request", {}, "run.41");
  events.sources[0].emit("stream.dropped", { reason: "overflow" });
  events.sources[0].drop();
  client.openEvents({ resume: true });
  assert.equal(
    events.sources[1].url,
    `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}&last_event_id=run.41`,
  );
});

test("a fresh stream asks for no replay and forgets the last id", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:52001", password: "pw" });
  client.openEvents();
  events.sources[0].emit("log.added", {}, "run.41");
  events.sources[0].drop();
  client.openEvents();
  assert.equal(events.sources[1].url, `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}`);
  client.openEvents({ resume: true });
  assert.equal(events.sources[2].url, `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}`);
});

test("closing the stream on purpose keeps the last id for a resume", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:52001", password: "pw" });
  client.openEvents();
  events.sources[0].emit("log.added", {}, "run.9");
  client.closeEvents();
  client.openEvents({ resume: true });
  assert.equal(
    events.sources[1].url,
    `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}&last_event_id=run.9`,
  );
});

test("a stream reset reaches onReset with its reason, and its id is the one to resume from", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:52001", password: "pw" });
  const resets = [];
  client.openEvents();
  events.sources[0].emit("log.added", {}, "old.3");
  events.sources[0].drop();
  client.openEvents({ resume: true, onReset: (reason) => resets.push(reason) });
  events.sources[1].emit("stream.reset", { reason: "expired" }, "old.9000");
  assert.deepEqual(resets, ["expired"]);
  events.sources[1].drop();
  client.openEvents({ resume: true });
  assert.equal(
    events.sources[2].url,
    `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}&last_event_id=old.9000`,
  );
});

test("a resume with no id to resume from (no event came yet) reports a reset once open", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:52001", password: "pw" });
  const resets = [];
  client.openEvents();
  events.sources[0].drop();
  client.openEvents({ resume: true, onReset: (reason) => resets.push(reason) });
  assert.equal(events.sources[1].url, `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}`);
  assert.deepEqual(resets, []);
  events.sources[1].open();
  assert.deepEqual(resets, ["none"]);
});

test("a fresh stream whose first event is stream.connected resumes from its id without resetting", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:52001", password: "pw" });
  const resets = [];
  client.openEvents();
  events.sources[0].emit("stream.connected", {}, "run.0");
  events.sources[0].drop();
  client.openEvents({ resume: true, onReset: (reason) => resets.push(reason) });
  assert.equal(
    events.sources[1].url,
    `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}&last_event_id=run.0`,
  );
  events.sources[1].open();
  assert.deepEqual(resets, []);

  // Repeated quiet drops keep the initial id and still do not trigger a reset.
  events.sources[1].drop();
  client.openEvents({ resume: true, onReset: (reason) => resets.push(reason) });
  assert.equal(
    events.sources[2].url,
    `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}&last_event_id=run.0`,
  );
  events.sources[2].open();
  assert.deepEqual(resets, []);
});

test("openEvents({ lastEventId }) seeds a fresh stream with bootstrap's cursor and preserves it on resume", () => {
  const { client, events } = setup();
  client.use({ url: "http://127.0.0.1:52001", password: "pw" });
  const resets = [];
  client.openEvents({ resume: false, lastEventId: "run.42", onReset: (reason) => resets.push(reason) });
  assert.equal(
    events.sources[0].url,
    `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}&last_event_id=run.42`,
  );
  events.sources[0].open();
  assert.deepEqual(resets, []);

  // Even if the stream drops before any new event arrives, resuming keeps run.42.
  events.sources[0].drop();
  client.openEvents({ resume: true, onReset: (reason) => resets.push(reason) });
  assert.equal(
    events.sources[1].url,
    `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}&last_event_id=run.42`,
  );
  events.sources[1].open();
  assert.deepEqual(resets, []);

  // A subsequent fresh openEvents() without lastEventId forgets it.
  client.openEvents({ resume: false });
  assert.equal(events.sources[2].url, `http://127.0.0.1:52001/events?websocket_payload_prefix=${WEBSOCKET_PAYLOAD_PREFIX}`);
});

test("a service the network can't reach is an unreachable error naming its address", async () => {
  const client = createServiceClient({
    fetch: async () => {
      throw new TypeError("Load failed");
    },
    EventSource: fakeEventSource().EventSource,
  });
  client.use({ url: "http://192.0.2.10:8888", password: "pw" });
  await assert.rejects(client.get("/service/status"), (err) => {
    assert.equal(err.code, "unreachable");
    assert.equal(err.message, "Couldn't reach 192.0.2.10:8888");
    return true;
  });
});

test("a call with a timeout that gets no answer gives up, naming the address", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { fetch, seen } = hangingFetch();
  const client = createServiceClient({ fetch, EventSource: fakeEventSource().EventSource });
  client.use({ url: "http://10.255.255.1:8888", password: "pw" });
  const pending = client.request("GET", "/service/status", { timeout: 10_000 });
  t.mock.timers.tick(9_999);
  assert.equal(seen.signal?.aborted, false);
  t.mock.timers.tick(1);
  await assert.rejects(pending, (err) => {
    assert.equal(err.code, "timeout");
    assert.equal(err.message, "No answer from 10.255.255.1:8888");
    return true;
  });
});

// bind(): requests tied to the connection the client points at now. Once
// use() points it elsewhere, they're superseded: never sent to the next
// connection, and an answer from the last one is dropped.
test("a bound request goes to the connection it was bound on", async () => {
  const { client, http } = setup(() => ({ status: 200, body: { project: "/a.marasi" } }));
  client.use({ url: "http://a:9000", password: "pa" });
  const bound = client.bind();

  const answer = await bound.post("/project/open", { path: "/a.marasi" });

  assert.deepEqual(answer, { project: "/a.marasi" });
  assert.equal(http.requests[0].url, "http://a:9000/project/open");
  assert.equal(bound.live(), true);
});

test("a bound request after the client moves to another connection is superseded and never sent", async () => {
  const { client, http } = setup();
  client.use({ url: "http://a:9000", password: "pa" });
  const bound = client.bind();
  client.use({ url: "http://b:9000", password: "pb" });

  const err = await bound.post("/project/open", { path: "/a.marasi" }).then(
    () => assert.fail("resolved"),
    (e) => e,
  );

  assert.equal(err.code, "superseded");
  assert.equal(isSuperseded(err), true);
  assert.equal(bound.live(), false);
  assert.deepEqual(http.requests, []);
});

test("any use() supersedes, even pointing at nothing or at the same address", async () => {
  const { client } = setup();
  client.use({ url: "http://a:9000", password: "pa" });
  const first = client.bind();
  client.use(null);
  assert.equal(first.live(), false);
  client.use({ url: "http://a:9000", password: "pa" });
  const second = client.bind();
  client.use({ url: "http://a:9000", password: "pa" });
  assert.equal(second.live(), false);
});

test("a bound request whose answer lands after the client moved is superseded", async () => {
  let answer;
  const held = new Promise((resolve) => (answer = resolve));
  const fetch = async () => {
    await held;
    return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => '{"items":[]}' };
  };
  const slow = createServiceClient({ fetch, EventSource: class {} });
  slow.use({ url: "http://a:9000", password: "pa" });
  const pending = slow.bind().get("/checkpoint");
  slow.use({ url: "http://b:9000", password: "pb" });
  answer();

  const err = await pending.then(
    () => assert.fail("resolved"),
    (e) => e,
  );
  assert.equal(err.code, "superseded");
});

test("an unbound request follows the client to the next connection", async () => {
  const { client, http } = setup();
  client.use({ url: "http://a:9000", password: "pa" });
  client.use({ url: "http://b:9000", password: "pb" });

  await client.get("/dashboard");

  assert.equal(http.requests[0].url, "http://b:9000/dashboard");
});

test("a request aborted via caller signal rejects with an aborted error and cancels fetch", async () => {
  const { fetch, seen } = hangingFetch();
  const client = createServiceClient({ fetch, EventSource: fakeEventSource().EventSource });
  client.use({ url: "http://127.0.0.1:9000", password: "pw" });
  const ac = new AbortController();
  const pending = client.get("/traffic/count", undefined, { signal: ac.signal });
  assert.equal(seen.signal?.aborted, false);
  ac.abort();
  assert.equal(seen.signal?.aborted, true);
  await assert.rejects(pending, (err) => {
    assert.equal(isAborted(err), true);
    return true;
  });
});

test("switching connections with use() aborts in-flight fetch requests from the previous generation", async () => {
  const { fetch, seen } = hangingFetch();
  const client = createServiceClient({ fetch, EventSource: fakeEventSource().EventSource });
  client.use({ url: "http://a:9000", password: "pa" });
  const pending = client.bind().get("/traffic");
  assert.equal(seen.signal?.aborted, false);
  client.use({ url: "http://b:9000", password: "pb" });
  assert.equal(seen.signal?.aborted, true);
  await assert.rejects(pending, (err) => {
    assert.equal(isSuperseded(err), true);
    return true;
  });
});

test("use() also aborts in-flight unbound requests so hung sockets are freed on reconnect", async () => {
  const { fetch, seen } = hangingFetch();
  const client = createServiceClient({ fetch, EventSource: fakeEventSource().EventSource });
  client.use({ url: "http://a:9000", password: "pa" });
  const pending = client.get("/traffic/count");
  assert.equal(seen.signal?.aborted, false);
  client.use({ url: "http://a:9000", password: "pa" });
  assert.equal(seen.signal?.aborted, true);
  await assert.rejects(pending, (err) => {
    assert.equal(isAborted(err), true);
    return true;
  });
});

test("concurrent in-flight JSON GETs for the same URL share one fetch", async () => {
  let calls = 0;
  let release;
  const client = createServiceClient({
    fetch: () => {
      calls++;
      return new Promise((resolve) => {
        release = () =>
          resolve(
            new Response(JSON.stringify({ count: 42 }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
      });
    },
    EventSource: fakeEventSource().EventSource,
  });
  client.use({ url: "http://127.0.0.1:9000", password: "pw" });

  const first = client.get("/scope");
  const second = client.get("/scope");
  assert.equal(calls, 1);
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.deepEqual(a, { count: 42 });
  assert.deepEqual(b, { count: 42 });
  // Extra concurrent callers receive an isolated copy so mutations never bleed across callers.
  a.count = 99;
  assert.equal(b.count, 42);

  // After completion, a subsequent GET fetches fresh data.
  const third = client.get("/scope");
  assert.equal(calls, 2);
  release();
  assert.deepEqual(await third, { count: 42 });
});

test("a GET started after a write or SSE event does not join an older in-flight GET", async () => {
  let version = 1;
  const pendingGets = [];
  const events = fakeEventSource();
  const client = createServiceClient({
    fetch: (url, init) => {
      if (init.method === "POST") {
        version++;
        return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      const snapshot = version;
      return new Promise((resolve) => {
        pendingGets.push(() =>
          resolve(new Response(JSON.stringify({ v: snapshot }), { status: 200, headers: { "Content-Type": "application/json" } })),
        );
      });
    },
    EventSource: events.EventSource,
  });
  client.use({ url: "http://127.0.0.1:9000", password: "pw" });

  // 1. Write invalidates in-flight GET dedup.
  const staleGet = client.get("/launchpad/1");
  await client.post("/launchpad/1/link", {});
  const freshGet = client.get("/launchpad/1");
  assert.equal(pendingGets.length, 2);
  pendingGets.shift()();
  pendingGets.shift()();
  assert.deepEqual(await staleGet, { v: 1 });
  assert.deepEqual(await freshGet, { v: 2 });

  // 2. SSE event invalidates in-flight GET dedup.
  client.on("launchpad.linked", () => {});
  client.openEvents();
  const preEventGet = client.get("/launchpad/1");
  version = 3;
  events.sources[0].emit("launchpad.linked", { id: "1" });
  const postEventGet = client.get("/launchpad/1");
  assert.equal(pendingGets.length, 2);
  pendingGets.shift()();
  pendingGets.shift()();
  assert.deepEqual(await preEventGet, { v: 2 });
  assert.deepEqual(await postEventGet, { v: 3 });
});

test("target() returns the active connection URL and password, and bind().target/signal follow connection switches", () => {
  const { client } = setup();
  assert.equal(client.target("/project/export"), null);
  client.use({ url: "http://127.0.0.1:9000", password: "pw" });
  const link = client.bind();
  assert.deepEqual(client.target("/project/export"), { url: "http://127.0.0.1:9000/project/export", password: "pw" });
  assert.deepEqual(link.target("/project/export"), { url: "http://127.0.0.1:9000/project/export", password: "pw" });
  assert.equal(link.signal.aborted, false);

  client.use({ url: "http://127.0.0.1:9001", password: "next" });
  assert.equal(link.signal.aborted, true);
  assert.throws(() => link.target("/project/export"), (err) => err.code === "superseded");
});
