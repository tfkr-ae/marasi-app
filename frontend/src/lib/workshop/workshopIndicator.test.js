import { test } from "node:test";
import assert from "node:assert/strict";
import { workshopIndicator } from "./workshopIndicator.js";

test("workshopIndicator shows a green live dot only when Bench hook status is attached", () => {
  assert.deepEqual(workshopIndicator(null), { active: false, dot: "", title: "Workshop" });
  assert.deepEqual(workshopIndicator({ status: "detached" }), { active: false, dot: "", title: "Workshop" });
  assert.deepEqual(workshopIndicator({ status: "untrusted_pending", snippetName: "Foreign hook" }), {
    active: false,
    dot: "",
    title: "Workshop",
  });
  assert.deepEqual(workshopIndicator({ status: "attached", snippetName: "JWT Stripper" }), {
    active: true,
    dot: "bg-success-500",
    title: "Workshop · Bench hook active: JWT Stripper",
  });
  assert.deepEqual(workshopIndicator({ status: "attached", snippetName: "" }), {
    active: true,
    dot: "bg-success-500",
    title: "Workshop · Bench hook active",
  });
});
