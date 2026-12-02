// The start screen's choices before the first project loads: Continue with
// the project after its load failed, and the CLI version check that holds
// the first load for Install or Continue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createConnectionStore, initialConnection, reduce } from "./createConnectionStore.js";

function run(...actions) {
  let state = initialConnection();
  const steps = [];
  const refusals = [];
  for (const action of actions) {
    const next = reduce(state, action);
    if (next.refusal) refusals.push(next.refusal);
    state = next.state;
    steps.push(...next.steps);
  }
  return { state, steps, refusals };
}

const status = { version: "01.11.2026", channel: "release", api: 1, run_id: "run-1", project: "/p/work.marasi" };
const up = { type: "INSTANCE_UP", url: "http://127.0.0.1:51391", password: "pw", startedByApp: true };
const connected = [{ type: "APP_STARTED" }, up, { type: "CONNECTED", status }];
const mismatch = { running: "01.11.2026", carried: "20.11.2026", channel: "release" };

test("Continue after a failed first load enters the project, reopens /events and resyncs", () => {
  const { state, steps } = run(...connected, { type: "LOAD_FAILED", error: "GET /x: 404" }, { type: "CONTINUE_PROJECT" });
  assert.equal(state.phase, "connected");
  assert.equal(state.loaded, true);
  assert.equal(state.loadFailed, false);
  assert.equal(state.error, null);
  assert.deepEqual(
    steps.slice(-3).map((step) => step.type),
    ["open-events", "mark-loaded", "resync"],
  );
  assert.equal(steps.at(-2).path, "/p/work.marasi");
});

test("Continue is refused unless the first load failed", () => {
  assert.deepEqual(run(...connected, { type: "CONTINUE_PROJECT" }).refusals, ["No project failed to load."]);
  const unreachable = run({ type: "APP_STARTED" }, up, { type: "CONNECT_FAILED", error: "x" }, { type: "CONTINUE_PROJECT" });
  assert.deepEqual(unreachable.refusals, ["No project failed to load."]);
});

test("a CLI mismatch holds the first load and closes the stream; Continue loads without checking again", () => {
  const held = run(...connected, { type: "CLI_MISMATCH", mismatch });
  assert.deepEqual(held.state.cliMismatch, mismatch);
  assert.equal(held.state.phase, "connected");
  assert.equal(held.steps.at(-1).type, "close-events");

  const kept = run(...connected, { type: "CLI_MISMATCH", mismatch }, { type: "KEEP_SERVICE_VERSION" });
  assert.equal(kept.state.cliMismatch, null);
  const [open, load] = kept.steps.slice(-2);
  assert.equal(open.type, "open-events");
  assert.equal(load.type, "load-project");
  assert.equal(load.skipCLICheck, true);
  assert.equal(load.status.project, "/p/work.marasi");
});

test("Retry during a CLI mismatch begins again and clears it", () => {
  const { state } = run(...connected, { type: "CLI_MISMATCH", mismatch }, { type: "RETRY" });
  assert.equal(state.phase, "starting");
  assert.equal(state.cliMismatch, null);
});

test("a mismatch after the project loaded changes nothing", () => {
  const { refusals } = run(...connected, { type: "PROJECT_LOADED", path: status.project }, { type: "CLI_MISMATCH", mismatch });
  assert.deepEqual(refusals, ["No project is loading."]);
});

function fakeApi(found) {
  const calls = [];
  const api = {
    connectLocal: async () => ({ url: "http://127.0.0.1:51391", password: "pw", startedByApp: true }),
    use: () => {},
    readStatus: async () => status,
    openEvents: (handlers) => calls.push(handlers.resume ? "resumeEvents" : "openEvents"),
    closeEvents: () => calls.push("closeEvents"),
    cliMismatch: async (connection, loaded) => {
      calls.push(["cliMismatch", connection.kind, loaded.version]);
      return found;
    },
    loadProject: async (loaded) => calls.push(["loadProject", loaded.project]),
    markLoaded: (path) => calls.push(["markLoaded", path]),
    resync: async () => calls.push("resync"),
  };
  return { api, calls };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

test("the store loads at once when the running service matches the carried CLI", async () => {
  const { api, calls } = fakeApi(null);
  const store = createConnectionStore(api);
  store.start();
  await settle();
  await settle();
  assert.deepEqual(calls, ["openEvents", ["cliMismatch", "local", "01.11.2026"], ["loadProject", "/p/work.marasi"]]);
  assert.equal(get(store).cliMismatch, null);
});

test("the store holds the load on a mismatch until Continue", async () => {
  const { api, calls } = fakeApi(mismatch);
  const store = createConnectionStore(api);
  store.start();
  await settle();
  await settle();
  assert.deepEqual(get(store).cliMismatch, mismatch);
  assert.equal(calls.some((call) => call[0] === "loadProject"), false);

  calls.length = 0;
  store.keepServiceVersion();
  await settle();
  assert.deepEqual(calls, ["openEvents", ["loadProject", "/p/work.marasi"]]);
});

test("a restart that reconnects clears the mismatch", () => {
  const held = run(...connected, { type: "CLI_MISMATCH", mismatch });
  let state = held.state;
  state = reduce(state, { type: "RESTART", confirmed: true }).state;
  state = reduce(state, { type: "RESTART_CONFIRMED" }).state;
  state = reduce(state, { type: "RESTART_ACCEPTED" }).state;
  assert.equal(state.phase, "reconnecting");
  const next = reduce(state, { type: "RECONNECTED", status: { ...status, version: "20.11.2026", run_id: "run-2" } });
  assert.equal(next.state.cliMismatch, null);
  assert.equal(next.state.phase, "connected");
  // Still the first load: it checks the version again and offers Continue on failure.
  assert.equal(next.steps.at(-1).type, "load-project");
  assert.equal(next.steps.at(-1).skipCLICheck, undefined);
});
