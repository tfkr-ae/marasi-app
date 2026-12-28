import { test } from "node:test";
import assert from "node:assert/strict";
import { currentSettings, copyDay } from "./savedData.js";

test("a saved setting is used while it still fits its declaration, else the default", () => {
  const declared = [
    { key: "size", type: "number", default: 3, min: 1, max: 8 },
    { key: "mode", type: "choice", default: "weak", choices: ["weak", "all"] },
    { key: "on", type: "boolean", default: true },
  ];
  assert.deepEqual(currentSettings(declared, { size: 8, mode: "all", on: false, old: 1 }), { size: 8, mode: "all", on: false });
  assert.deepEqual(currentSettings(declared, { size: 9, mode: "none", on: "no" }), { size: 3, mode: "weak", on: true });
});

test("saved data is from today or a date, with the time to tell copies apart", () => {
  const now = new Date(2026, 11, 28, 18, 0);
  assert.equal(copyDay(new Date(2026, 11, 28, 9, 5).toISOString(), { now }), "today");
  assert.equal(copyDay(new Date(2026, 11, 12, 9, 5).toISOString(), { now }), "12 Dec 2026");
  assert.equal(copyDay(new Date(2026, 11, 28, 9, 5).toISOString(), { now, time: true }), "today, 09:05");
});
