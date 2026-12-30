import { test } from "node:test";
import assert from "node:assert/strict";
import { timed } from "../lib/testTime.js";
import { burstSchedule, eventBatch } from "./eventBatch.js";

// A schedule the test runs by hand.
function manualSchedule() {
  const pending = [];
  const schedule = (run) => pending.push(run);
  const flush = () => pending.splice(0).forEach((run) => run());
  return { schedule, flush, pending };
}

test("events queued before the scheduled flush land in one call, in order", () => {
  const { schedule, flush, pending } = manualSchedule();
  const calls = [];
  const push = eventBatch((events) => calls.push(events), schedule);
  push("a");
  push("b");
  push("c");
  assert.equal(pending.length, 1);
  assert.deepEqual(calls, []);
  flush();
  assert.deepEqual(calls, [["a", "b", "c"]]);

  push("d");
  push.clear();
  flush();
  assert.deepEqual(calls, [["a", "b", "c"]]);

  push("e");
  flush();
  assert.deepEqual(calls, [["a", "b", "c"], ["e"]]);
});

timed("burstSchedule flushes a lone event at once, backs off during a burst, and resets after quiet", async () => {
  const batches = [];
  const times = [];
  const push = eventBatch((events) => {
    batches.push(events);
    times.push(Date.now());
  }, burstSchedule());
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const start = Date.now();
  push("alone");
  await Promise.resolve();
  assert.deepEqual(batches, [["alone"]]);
  assert.equal(times[0], start);

  // Back-to-back events coalesce into the backoff window (16 ms).
  push("b1");
  await wait(5);
  push("b2");
  assert.equal(batches.length, 1);
  await wait(20);
  assert.deepEqual(batches, [["alone"], ["b1", "b2"]]);

  // After > 200 ms of quiet, the next event lands immediately again.
  await wait(220);
  const afterQuiet = Date.now();
  push("quiet");
  await Promise.resolve();
  assert.deepEqual(batches, [["alone"], ["b1", "b2"], ["quiet"]]);
  assert.equal(times[2], afterQuiet);
});
