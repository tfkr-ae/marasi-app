import { test } from "node:test";
import assert from "node:assert/strict";
import { updateThenRestart } from "./remoteUpdate.js";

// A fake service update store whose GET /update answers from `snapshots`.
function fakeUpdate(initial, { check, install, snapshots = [] } = {}) {
  let state = { supported: true, available: null, restartRequired: false, install: null, ...initial };
  const calls = [];
  return {
    calls,
    state: () => state,
    async check() {
      calls.push("check");
      const out = check ? check() : { ok: true };
      state = { ...state, ...(out.state ?? {}) };
      return out;
    },
    async install() {
      calls.push("install");
      const out = install ? install() : { ok: true };
      state = { ...state, install: { state: "running" } };
      return out;
    },
    async load() {
      calls.push("load");
      state = { ...state, ...(snapshots.shift() ?? {}) };
      return { ok: true };
    },
  };
}

const noWait = async () => {};

test("checks, installs, waits for the install, then restarts", async () => {
  const update = fakeUpdate(
    {},
    {
      check: () => ({ ok: true, state: { available: { version: "20.11.2026" } } }),
      snapshots: [{}, { restartRequired: true }],
    },
  );
  const steps = [];
  let restarted = 0;
  const result = await updateThenRestart({
    update,
    restart: () => restarted++,
    onStep: (step) => steps.push(step),
    wait: noWait,
  });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(update.calls, ["check", "install", "load", "load"]);
  assert.deepEqual(steps, ["installing", "restarting"]);
  assert.equal(restarted, 1);
});

test("an update already installed only restarts", async () => {
  const update = fakeUpdate({ restartRequired: true });
  let restarted = 0;
  const result = await updateThenRestart({ update, restart: () => restarted++, wait: noWait });
  assert.equal(result.ok, true);
  assert.deepEqual(update.calls, []);
  assert.equal(restarted, 1);
});

test("nothing newer, a failed install, or a service without updates never restarts", async () => {
  const restart = () => assert.fail("restarted");
  const none = fakeUpdate({}, { check: () => ({ ok: true }) });
  assert.deepEqual(await updateThenRestart({ update: none, restart, wait: noWait }), {
    ok: false,
    text: "No newer Marasi to install",
  });

  const failing = fakeUpdate(
    { available: { version: "20.11.2026" } },
    { snapshots: [{ install: { state: "failed", message: "Build is not signed" } }] },
  );
  assert.deepEqual(await updateThenRestart({ update: failing, restart, wait: noWait }), {
    ok: false,
    text: "Build is not signed",
  });

  const unsupported = fakeUpdate({ supported: false });
  assert.equal((await updateThenRestart({ update: unsupported, restart, wait: noWait })).ok, false);
});

test("an install that never finishes gives up", async () => {
  let t = 0;
  const update = fakeUpdate({ available: { version: "20.11.2026" } });
  const result = await updateThenRestart({
    update,
    restart: () => assert.fail("restarted"),
    wait: noWait,
    now: () => (t += 60_000),
    timeoutMs: 120_000,
  });
  assert.deepEqual(result, { ok: false, text: "The update is taking too long" });
});
