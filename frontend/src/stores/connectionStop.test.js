// Stop and Start from inside the app: the connection store's `stopped`
// phase, reached by stopping the active connection's instance and left only
// by the researcher's Start (local) or Retry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createConnectionStore, initialConnection, reduce } from "./createConnectionStore.js";
import { makeTimers, reached, run, runFrom, settle } from "./connectionTestKit.js";

const status = {
  version: "dev",
  api: 1,
  run_id: "run-1",
  project: "/p/engagement.marasi",
  proxy_listener: "127.0.0.1:8080",
};
const remote = {
  id: "remote-1",
  kind: "remote",
  name: "Lab",
  url: "http://10.0.0.5:8443",
};

// Runs `actions` through the reducer from a connected local connection
// (`owned` says whether the run is the app's) and returns the last state,
// the step types and the refusals.
function from(owned, ...actions) {
  const { state } = run(
    { type: "APP_STARTED" },
    {
      type: "INSTANCE_UP",
      url: "http://127.0.0.1:51391",
      password: "pw",
      startedByApp: owned,
    },
    { type: "CONNECTED", status },
  );
  return runFrom(state, ...actions);
}

test("Stop of an owned run closes the stream and stops the instance, then the store is stopped", () => {
  const stopping = from(true, { type: "STOP" });
  assert.deepEqual(stopping.types, ["close-events", "stop-instance"]);
  assert.equal(stopping.steps[1].id, "local");

  const { state, refusals, types } = from(
    true,
    { type: "STOP" },
    { type: "STREAM_DROPPED" },
    { type: "INSTANCE_STOPPED" },
  );
  assert.deepEqual(refusals, []);
  assert.equal(state.phase, "stopped");
  // The proxy listener stopped too, though no event came over the closed stream.
  assert.deepEqual(types, ["close-events", "stop-instance", "service-stopped"]);
  assert.equal(state.owned, false);
  // The pages keep the project they show, which Start opens again.
  assert.equal(state.project, "/p/engagement.marasi");
});

test("Stop of a run the app doesn't own asks first, and Cancel keeps it running", () => {
  const asked = from(false, { type: "STOP" });
  assert.equal(asked.state.stopAsk, true);
  assert.deepEqual(asked.types, []);
  assert.equal(asked.state.phase, "connected");

  const cancelled = from(false, { type: "STOP" }, { type: "CANCEL_STOP" });
  assert.equal(cancelled.state.stopAsk, false);
  assert.deepEqual(cancelled.types, []);

  const confirmed = from(false, { type: "STOP" }, { type: "STOP", confirmed: true }, { type: "INSTANCE_STOPPED" });
  assert.deepEqual(confirmed.types, ["close-events", "stop-instance", "service-stopped"]);
  assert.equal(confirmed.state.phase, "stopped");
  assert.equal(confirmed.state.stopAsk, false);
});

test("nothing leaves stopped by itself", () => {
  const { state, types } = from(
    true,
    { type: "STOP" },
    { type: "INSTANCE_STOPPED" },
    { type: "STREAM_DROPPED" },
    { type: "RECONNECT_NOW" },
    { type: "STREAM_RESET", reason: "restarted" },
    { type: "FOLLOW_SWITCH", path: "/p/other.marasi" },
    { type: "STATUS_REFRESHED", status },
    { type: "SERVICE_RESTARTING" },
  );
  assert.equal(state.phase, "stopped");
  assert.deepEqual(types, ["close-events", "stop-instance", "service-stopped"]);
});

test("Start is only for a stopped local connection; a stopped remote offers Retry", () => {
  assert.equal(from(true, { type: "START" }).refusals.length, 1);

  const stoppedRemote = {
    ...initialConnection(),
    phase: "stopped",
    connection: remote,
    connections: [remote],
  };
  assert.notEqual(reduce(stoppedRemote, { type: "START" }).refusal, null);
  const retried = reduce(stoppedRemote, { type: "RETRY" });
  assert.equal(retried.state.phase, "connecting");
  assert.deepEqual(
    retried.steps.map((s) => s.type),
    ["connect-remote"],
  );
});

// A fake api over the Go bindings and the service client, recording calls.
function fakeApi() {
  const calls = [];
  let onDrop = null;
  const api = {
    connectLocal: async (id) => {
      calls.push(["connectLocal", id]);
      return { url: "http://127.0.0.1:51391", password: "pw", startedByApp: true };
    },
    stopLocal: async (id) => calls.push(["stopLocal", id]),
    serviceStopped: async () => calls.push("serviceStopped"),
    startLocal: async (id, project) => calls.push(["startLocal", id, project]),
    use: (connection) => calls.push(["use", connection?.url ?? null]),
    readStatus: async () => {
      calls.push("readStatus");
      return status;
    },
    openEvents: (handlers) => {
      calls.push(handlers.resume ? "resumeEvents" : "openEvents");
      onDrop = handlers.onDrop;
    },
    closeEvents: () => calls.push("closeEvents"),
    loadProject: async (loaded) => calls.push(["loadProject", loaded.project]),
    reloadProject: async (loaded) => calls.push(["reloadProject", loaded.project]),
  };
  return { api, calls, timers: makeTimers(), drop: () => onDrop?.({ status: null }) };
}

async function connectedStore() {
  const fake = fakeApi();
  const store = createConnectionStore(fake.api, fake.timers);
  store.start();
  await reached(store, "connected");
  await settle();
  fake.calls.length = 0;
  return { store, ...fake };
}

test("stop() stops the local instance through Go and the store stays stopped after the stream drops", async () => {
  const { store, calls, timers, drop } = await connectedStore();

  assert.equal(store.stop(), null);
  await reached(store, "stopped");
  drop();
  await settle();

  assert.deepEqual(calls, ["closeEvents", ["stopLocal", "local"], "serviceStopped"]);
  assert.equal(get(store).phase, "stopped");
  assert.deepEqual(timers.waits(), []);
});

test("start() from stopped starts the instance on its project and loads it in full", async () => {
  const { store, calls } = await connectedStore();
  store.stop();
  await reached(store, "stopped");
  calls.length = 0;

  store.startInstance();
  const connected = await reached(store, "connected");
  await settle();

  assert.deepEqual(calls, [
    ["startLocal", "local", "/p/engagement.marasi"],
    ["connectLocal", "local"],
    ["use", "http://127.0.0.1:51391"],
    "readStatus",
    "openEvents",
    ["reloadProject", "/p/engagement.marasi"],
  ]);
  assert.equal(connected.owned, true);
});

test("a failed Start shows the error, and Retry starts the instance on the same project", async () => {
  const { store, api, calls } = await connectedStore();
  store.stop();
  await reached(store, "stopped");
  let failOnce = true;
  const startLocal = api.startLocal;
  api.startLocal = async (id, project) => {
    calls.push(["startLocal", id, project]);
    if (failOnce) {
      failOnce = false;
      throw new Error("starting the local instance: instance_failed (): no such file");
    }
    return startLocal(id, project);
  };

  store.startInstance();
  const failed = await reached(store, "failed");
  assert.match(failed.error, /no such file/);

  calls.length = 0;
  store.retry();
  await reached(store, "connected");
  assert.deepEqual(calls[0], ["startLocal", "local", "/p/engagement.marasi"]);
});

test("what is still to be saved is saved before a stop, a restart and a switch, and a switch meanwhile ends the first two", async () => {
  const lab = { id: "lab", kind: "remote", name: "Lab", url: "http://10.0.0.5:9000" };
  for (const [act, then] of [
    ["stop", ["stopLocal", "local"]],
    ["restart", "restartService"],
    ["switchTo", ["use", lab.url]],
  ]) {
    for (const overtaken of act === "switchTo" ? [false] : [false, true]) {
      const { api, calls, timers } = fakeApi();
      let saved;
      Object.assign(api, {
        listConnections: async () => ({ connections: [initialConnection().connection, lab], activeId: "local" }),
        connectionPassword: async () => "pw",
        setActive: async () => {},
        clearStores: async () => {},
        confirmSwitch: async () => true,
        restartService: async () => calls.push("restartService"),
        saveStores: () => (calls.push("save"), new Promise((resolve) => (saved = resolve))),
      });
      const store = createConnectionStore(api, timers);
      store.start();
      await reached(store, "connected");
      await settle();
      calls.length = 0;
      store[act]("lab");
      await settle();
      await settle();
      const went = () => calls.some((call) => JSON.stringify(call) === JSON.stringify(then));
      assert.deepEqual([calls.includes("save"), went()], [true, false], act);
      if (overtaken) store.dispatch({ type: "SWITCH_CONFIRMED", id: "lab" });
      saved();
      await settle();
      await settle();
      assert.equal(went(), !overtaken, `${act}, overtaken: ${overtaken}`);
    }
  }
});
