// What starts with the project. app_interface_start_test.go has the Go side.
import assert from "node:assert/strict";
import { test } from "node:test";
import { get } from "svelte/store";
import { createInterfaceStarts, startsWithProject } from "./createInterfaceStarts.js";

const NOTES = "acme/notes";

test("nothing starts before it is known what does, nor what is off, and what is on starts whatever its approval said", async () => {
  const starts = createInterfaceStarts({ read: async () => ({ on: [], off: [] }), turn: async (id, on) => (on ? { on: [id], off: [] } : { on: [], off: [id] }) });
  const does = (agreed) => startsWithProject(get(starts), NOTES, agreed);
  assert.deepEqual([does(true), does(false)], [false, false]);
  await starts.read();
  assert.deepEqual([does(true), does(false)], [true, false]);
  await starts.turn(NOTES, true);
  assert.deepEqual([does(true), does(false)], [true, true]);
  await starts.turn(NOTES, false);
  assert.deepEqual([does(true), does(false)], [false, false]);
});
