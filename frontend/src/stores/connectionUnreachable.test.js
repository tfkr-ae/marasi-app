// The connection store reaching a remote the network can't reach, through
// the real service client: a refused or blocked connection (macOS ATS reads
// only "Load failed"), a host that never answers, and silently dead pooled
// keep-alive sockets after an idle SSE stream drops.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createConnectionStore } from "./createConnectionStore.js";
import { connectionServiceApi } from "./connectionServiceApi.js";
import { createServiceClient } from "../lib/service/client.js";
import { createFetchEventSource } from "../lib/service/sse.js";
import { timed } from "../lib/testTime.js";

const local = { id: "local", kind: "local", name: "Local", url: "" };
const lab = { id: "remote-1", kind: "remote", name: "Lab", url: "http://192.0.2.10:8888", noPassword: false };

function storeOver(fetch, loaded = []) {
  const client = createServiceClient({ fetch, EventSource: class {} });
  return createConnectionStore({
    listConnections: async () => ({ connections: [local, lab], activeId: "remote-1" }),
    connectionPassword: async () => "pw",
    connectLocal: async () => ({ url: "http://127.0.0.1:7000", password: "local-pw", startedByApp: true }),
    confirmSwitch: async () => true,
    setActive: async () => {},
    clearStores: async () => {},
    use: (connection) => client.use(connection),
    readStatus: (options) => client.request("GET", "/service/status", options),
    openEvents: () => {},
    closeEvents: () => {},
    loadProject: async (status) => loaded.push(status.project),
    reloadProject: async (status) => loaded.push(status.project),
  });
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("a remote that never answers fails after 10 s instead of connecting forever", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const store = storeOver(
    (url, init) =>
      new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
  );
  await store.start();
  await settle();
  t.mock.timers.tick(9_999);
  await settle();
  assert.equal(get(store).phase, "connecting");
  t.mock.timers.tick(1);
  await settle();
  const state = get(store);
  assert.equal(state.phase, "failed");
  assert.equal(state.error, "No answer from 192.0.2.10:8888");
});

// Local's status, from the instance Go started.
const localStatus = () =>
  new Response(JSON.stringify({ project: "/local/scratch.marasi", run_id: "run-1" }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

const neverAnswersRemote = (url, init) =>
  url.startsWith("http://127.0.0.1:7000")
    ? Promise.resolve(localStatus())
    : new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));

test("switching to Local while a remote is still connecting starts Local and loads its project", async () => {
  const loaded = [];
  const store = storeOver(neverAnswersRemote, loaded);
  await store.start();
  await settle();
  assert.equal(get(store).phase, "connecting");
  store.switchTo("local");
  for (let i = 0; i < 5; i++) await settle();
  const state = get(store);
  assert.equal(state.connection.id, "local");
  assert.equal(state.phase, "connected");
  assert.deepEqual(loaded, ["/local/scratch.marasi"]);
});

test("switching to Local after a remote failed starts Local and loads its project", async () => {
  const loaded = [];
  const store = storeOver(async (url) => {
    if (url.startsWith("http://127.0.0.1:7000")) {
      return localStatus();
    }
    throw new TypeError("Load failed");
  }, loaded);
  await store.start();
  await settle();
  assert.equal(get(store).phase, "failed");
  store.switchTo("local");
  for (let i = 0; i < 5; i++) await settle();
  const state = get(store);
  assert.equal(state.connection.id, "local");
  assert.equal(state.phase, "connected");
  assert.deepEqual(loaded, ["/local/scratch.marasi"]);
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const remoteStatus = () =>
  new Response(JSON.stringify({ project: "/remote/app.marasi", run_id: "run-r1", api: 1 }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

// Simulates a browser HTTP/1.1 pool holding `deadSockets` silently blackholed
// idle sockets before dialing fresh sockets, plus an SSE stream that goes
// silently dead once `blackhole()` is called.
function stalePoolEnvironment({ deadSockets = 5, idleTimeoutMs = 500, onFreshStatus = remoteStatus } = {}) {
  let blackholed = false;
  let deadRemaining = 0;
  const abortedDead = [];
  const statusCalls = [];
  const eventCalls = [];

  const fetch = (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname === "/events") {
      eventCalls.push({ url: String(url), aborted: false });
      const entry = eventCalls.at(-1);
      init.signal?.addEventListener("abort", () => {
        entry.aborted = true;
      });
      const body = new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode(": connected\n\n"));
          if (!blackholed) {
            c.enqueue(new TextEncoder().encode('event: log.added\nid: run-r1.1\ndata: {"ok":true}\n\n'));
          }
          // Healthy streams (before blackhole or after reopening on a fresh
          // socket) emit periodic : heartbeat comments as Marasi does.
          const isReopened = eventCalls.length > 1;
          const hb = setInterval(() => {
            if (!blackholed || isReopened) {
              try {
                c.enqueue(new TextEncoder().encode(": heartbeat\n\n"));
              } catch {}
            }
          }, Math.max(50, Math.floor(idleTimeoutMs / 3)));
          init.signal?.addEventListener("abort", () => {
            clearInterval(hb);
            try {
              c.error(new DOMException("aborted", "AbortError"));
            } catch {}
          });
        },
      });
      return Promise.resolve({ ok: true, status: 200, body });
    }

    statusCalls.push({ url: String(url), cache: init.cache ?? null });
    if (blackholed && deadRemaining > 0) {
      deadRemaining--;
      const slot = deadSockets - deadRemaining;
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          abortedDead.push(slot);
          reject(new DOMException("aborted", "AbortError"));
        });
      });
    }
    return Promise.resolve(onFreshStatus());
  };

  const EventSource = createFetchEventSource(fetch, { idleTimeoutMs });
  const client = createServiceClient({ fetch, EventSource });
  const projectStore = {
    leave: () => {},
    loadService: async () => {},
    reload: async () => {},
    loaded: () => {},
    closeFollowed: () => {},
  };
  const store = createConnectionStore({
    ...connectionServiceApi(client, projectStore),
    listConnections: async () => ({ connections: [local, lab], activeId: "remote-1" }),
    connectionPassword: async () => "pw",
    connectLocal: async () => ({ url: "http://127.0.0.1:7000", password: "local-pw", startedByApp: true }),
    confirmSwitch: async () => true,
    setActive: async () => {},
    clearStores: async () => {},
  });

  return {
    store,
    client,
    statusCalls,
    eventCalls,
    abortedDead,
    blackhole() {
      blackholed = true;
      deadRemaining = deadSockets;
    },
  };
}

timed("a silently dead stream with 5 dead pooled sockets flushes them and reconnects in one attempt", async () => {
  const env = stalePoolEnvironment({ deadSockets: 5, idleTimeoutMs: 500 });
  await env.store.start();
  await delay(50);
  assert.equal(get(env.store).phase, "connected");
  assert.equal(env.eventCalls.length, 1);

  env.blackhole();

  // Idle watchdog fires at 500 ms -> reconnecting.
  await delay(550);
  assert.equal(get(env.store).phase, "reconnecting");
  assert.equal(env.eventCalls[0].aborted, true);

  // Backoff(1) = 1,000 ms, Wave 1 hangs 1,500 ms on dead #1, Wave 2 flushes #2..#5
  // and wins on fresh #6 immediately (~2,500 ms after drop), aborting all 5 dead sockets.
  await delay(3_000);
  assert.equal(get(env.store).phase, "connected");
  assert.equal(get(env.store).attempt, 0);
  assert.equal(env.abortedDead.length, 5, "all 5 dead pooled sockets should be aborted/evicted");
  assert.equal(env.eventCalls.length, 2, "stream should reopen on reconnect");
  assert.match(env.eventCalls[1].url, /last_event_id=run-r1\.1/);
  env.client.closeEvents();
});

timed("all 6 dead pooled sockets are evicted together and Wave 3 reconnects within one attempt", async () => {
  const env = stalePoolEnvironment({ deadSockets: 6, idleTimeoutMs: 500 });
  await env.store.start();
  await delay(50);
  assert.equal(get(env.store).phase, "connected");

  env.blackhole();
  await delay(550);
  assert.equal(get(env.store).phase, "reconnecting");

  // Backoff(1) = 1,000 ms + Wave 1+2 flush (3,500 ms) + settle (50 ms) + Wave 3 fresh socket.
  await delay(5_000);
  assert.equal(get(env.store).phase, "connected");
  assert.equal(get(env.store).attempt, 0);
  assert.equal(env.abortedDead.length, 6, "all 6 dead pooled sockets should be evicted");
  assert.equal(env.eventCalls.length, 2);
  env.client.closeEvents();
});

timed("a healthy reconnect probe sends only one plain GET /service/status with cache no-store", async () => {
  const env = stalePoolEnvironment({ deadSockets: 0, idleTimeoutMs: 500 });
  await env.store.start();
  await delay(50);
  env.statusCalls.length = 0;

  env.blackhole();
  await delay(550);
  assert.equal(get(env.store).phase, "reconnecting");

  await delay(1_200);
  assert.equal(get(env.store).phase, "connected");
  assert.equal(env.statusCalls.length, 1);
  assert.equal(env.statusCalls[0].url, "http://192.0.2.10:8888/service/status");
  assert.equal(env.statusCalls[0].cache, "no-store");
  env.client.closeEvents();
});

timed("a 401 or immediate ECONNREFUSED on reconnect fails fast without launching flush probes", async () => {
  let rejectWith = null;
  const env = stalePoolEnvironment({
    deadSockets: 0,
    idleTimeoutMs: 500,
    onFreshStatus: () => {
      if (rejectWith === "401") {
        return new Response(JSON.stringify({ error: "unauthorized", message: "bad pw" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (rejectWith === "refused") {
        throw new TypeError("Failed to fetch");
      }
      return remoteStatus();
    },
  });
  await env.store.start();
  await delay(50);
  assert.equal(get(env.store).phase, "connected");
  env.statusCalls.length = 0;

  // Immediate ECONNREFUSED: 1 probe, no flush burst, backs off to attempt 2.
  rejectWith = "refused";
  env.blackhole();
  await delay(550);
  assert.equal(get(env.store).phase, "reconnecting");
  await delay(1_100);
  assert.equal(env.statusCalls.length, 1);
  assert.equal(get(env.store).attempt, 2);

  // 401 on next attempt: 1 probe, transitions straight to auth-failed.
  rejectWith = "401";
  await delay(2_100);
  assert.equal(env.statusCalls.length, 2);
  assert.equal(get(env.store).phase, "auth-failed");
  env.client.closeEvents();
});

timed("a completely blackholed host respects the 10 s STATUS_TIMEOUT_MS budget on reconnect", async () => {
  const env = stalePoolEnvironment({ deadSockets: 100, idleTimeoutMs: 500 });
  await env.store.start();
  await delay(50);
  assert.equal(get(env.store).phase, "connected");

  env.blackhole();
  await delay(550);
  assert.equal(get(env.store).phase, "reconnecting");
  assert.equal(get(env.store).attempt, 1);

  // Backoff(1) = 1,000 ms starts attempt 1. Still trying at 9,500 ms into attempt 1.
  await delay(1_000 + 9_500);
  assert.equal(get(env.store).trying, true);
  assert.equal(get(env.store).attempt, 1);

  // Crossing 10,000 ms fails attempt 1 and advances to attempt 2.
  await delay(600);
  assert.equal(get(env.store).trying, false);
  assert.equal(get(env.store).attempt, 2);
  env.client.closeEvents();
});
