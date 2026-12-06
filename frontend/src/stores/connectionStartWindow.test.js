// A connection window starts on the connection its start spec names
// (lib/startSpec.js), not active_connection; without one it starts on
// active_connection as before. Switching still works within the window.
import { test } from "node:test";
import assert from "node:assert/strict";
import { initialConnection, reduce } from "./createConnectionStore.js";

const local = { id: "local", kind: "local", name: "Local" };
const lab = { id: "remote-lab", kind: "remote", name: "Lab", url: "http://10.0.0.5:9000" };
const vps = { id: "remote-vps", kind: "remote", name: "VPS", url: "http://10.0.0.9:9000" };
const connections = [local, lab, vps];

function run(...actions) {
  let state = initialConnection();
  const steps = [];
  for (const action of actions) {
    const next = reduce(state, action);
    state = next.state;
    steps.push(...next.steps);
  }
  return { state, steps };
}

test("a window with a start connection starts on it, not the active one", () => {
  const { state, steps } = run(
    { type: "CONNECTIONS_LOADED", connections, activeId: lab.id, startId: vps.id },
    { type: "APP_STARTED" },
  );
  assert.equal(state.connection.id, vps.id);
  assert.equal(state.phase, "connecting");
  assert.ok(!steps.some((step) => step.type === "set-active"), "starting a window doesn't change the active connection");
});

test("a window without a start connection starts on the active one", () => {
  const { state } = run({ type: "CONNECTIONS_LOADED", connections, activeId: lab.id }, { type: "APP_STARTED" });
  assert.equal(state.connection.id, lab.id);
});

test("a start connection that's no longer saved falls back to the active one", () => {
  const { state } = run(
    { type: "CONNECTIONS_LOADED", connections, activeId: lab.id, startId: "remote-gone" },
    { type: "APP_STARTED" },
  );
  assert.equal(state.connection.id, lab.id);
});

test("a later reload of the connections keeps the window on its connection", () => {
  const { state } = run(
    { type: "CONNECTIONS_LOADED", connections, activeId: lab.id, startId: vps.id },
    { type: "APP_STARTED" },
    { type: "CONNECTIONS_LOADED", connections, activeId: lab.id },
  );
  assert.equal(state.connection.id, vps.id);
});

test("switching in a window that started on its own connection switches it and saves the active one", () => {
  const { state, steps } = run(
    { type: "CONNECTIONS_LOADED", connections, activeId: lab.id, startId: vps.id },
    { type: "APP_STARTED" },
    { type: "SWITCH_CONFIRMED", id: local.id },
  );
  assert.equal(state.connection.id, local.id);
  assert.deepEqual(
    steps.filter((step) => step.type === "set-active").map((step) => step.id),
    [local.id],
  );
});
