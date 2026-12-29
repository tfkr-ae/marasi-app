import { test } from "node:test";
import assert from "node:assert/strict";
import { waitingBadge, waitingText } from "./waiting.js";

test("the badge counts the rigs that wait, and is gone with none", () => {
  assert.deepEqual(waitingBadge(0), { label: null, title: "Rigging" });
  assert.deepEqual(waitingBadge(1), { label: "1", title: "Rigging · 1 needs approval" });
  assert.deepEqual(waitingBadge(120), { label: "99+", title: "Rigging · 120 need approval" });
});

test("the toast names one waiting rig and counts several", () => {
  assert.equal(waitingText([{ name: "JWT Notes" }]), "JWT Notes needs approval");
  assert.equal(waitingText([{ name: "JWT Notes" }, { name: "Diff" }]), "2 rigs need approval");
});
