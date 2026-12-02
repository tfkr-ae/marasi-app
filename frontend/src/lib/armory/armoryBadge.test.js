import { test } from "node:test";
import assert from "node:assert/strict";
import { activeRunsText, armoryBadge } from "./armoryBadge.js";

test("with no active run there is no badge", () => {
  assert.deepEqual(armoryBadge(0), { label: null, text: "", title: "Armory" });
});

test("the badge counts the runs in progress", () => {
  assert.deepEqual(armoryBadge(2), { label: "2", text: "2 running", title: "Armory · 2 running" });
});

test("the badge counts paused runs too, and the title tells them apart", () => {
  assert.deepEqual(armoryBadge(3, 1), { label: "3", text: "2 running · 1 paused", title: "Armory · 2 running · 1 paused" });
  assert.deepEqual(armoryBadge(2, 2), { label: "2", text: "2 paused", title: "Armory · 2 paused" });
});

test("past 99 the badge reads 99+ and the title keeps the count", () => {
  assert.deepEqual(armoryBadge(120), { label: "99+", text: "120 running", title: "Armory · 120 running" });
});

test("the active runs read as running, paused or both", () => {
  assert.equal(activeRunsText(1), "1 running");
  assert.equal(activeRunsText(1, 1), "1 paused");
  assert.equal(activeRunsText(4, 1), "3 running · 1 paused");
});
