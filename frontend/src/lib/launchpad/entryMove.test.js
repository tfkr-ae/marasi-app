import { test } from "node:test";
import assert from "node:assert/strict";
import { dropTarget, moveRefusal } from "./entryMove.js";

// A row 20 px tall at y 100, so its halves meet at 110.
const row = (launchpadId, entryId) => ({ kind: "entry", launchpadId, entryId, top: 100, height: 20 });
const order = ["a", "b", "c", "d", "e"];

test("the top half of an entry row places the moved entries before it", () => {
  const target = dropTarget({ hit: row("lp1", "c"), pointerY: 105, order, moving: ["x"] });
  assert.deepEqual(target, { launchpadId: "lp1", before: "c", via: "entry", line: { entryId: "c", edge: "top" } });
});

test("the bottom half places them before the next entry, or at the end after the last", () => {
  assert.equal(dropTarget({ hit: row("lp1", "c"), pointerY: 115, order, moving: ["x"] }).before, "d");
  const last = dropTarget({ hit: row("lp1", "e"), pointerY: 115, order, moving: ["x"] });
  assert.deepEqual(last, { launchpadId: "lp1", before: null, via: "entry", line: { entryId: "e", edge: "bottom" } });
});

test("placement skips the entries being moved", () => {
  // Under b, with c and d moving: the first entry not moving is e.
  assert.equal(dropTarget({ hit: row("lp1", "b"), pointerY: 115, order, moving: ["c", "d"] }).before, "e");
  assert.equal(dropTarget({ hit: row("lp1", "d"), pointerY: 105, order, moving: ["d", "e"] }).before, null);
});

test("a launchpad row appends at its end", () => {
  const target = dropTarget({ hit: { kind: "launchpad", launchpadId: "lp2" }, pointerY: 0, order: ["z"], moving: ["a"] });
  assert.deepEqual(target, { launchpadId: "lp2", before: null, via: "launchpad", line: null });
});

test("anything else (including a host group header) is no drop target", () => {
  assert.equal(dropTarget({ hit: null, pointerY: 0, order, moving: ["a"] }), null);
  assert.equal(dropTarget({ hit: { kind: "host-group", hostGroupId: "host:a.test" }, pointerY: 0, order, moving: ["a"] }), null);
});

// Moving b and c out of lp1; lp2 is named Search and holds x.
const move = (fields) => ({
  sourceId: "lp1",
  ids: ["b", "c"],
  target: { launchpadId: "lp2", via: "launchpad" },
  targetName: "Search",
  targetIds: ["x"],
  pendingIds: [],
  ...fields,
});

test("entries still launching can be reordered in their own launchpad", () => {
  const reorder = { launchpadId: "lp1", via: "entry" };
  assert.equal(moveRefusal(move({ target: reorder, targetIds: ["a", "b", "c"], pendingIds: ["c"] })), null);
});

test("grouped entries or searching turn off reorders and drops between rows, with mode-specific reasons", () => {
  const between = { launchpadId: "lp2", via: "entry" };
  const reorder = { launchpadId: "lp1", via: "entry" };
  const ownRow = { launchpadId: "lp1", via: "launchpad" };
  assert.equal(moveRefusal(move({ groupEntries: "none", target: between })), null);
  assert.equal(moveRefusal(move({ groupEntries: "status", target: between })), "Grouped by status");
  assert.equal(moveRefusal(move({ groupEntries: "url", target: between })), "Grouped by URL context");
  assert.equal(moveRefusal(move({ groupEntries: "length", target: between })), "Grouped by length");
  assert.equal(moveRefusal(move({ groupEntries: "length", target: reorder, targetIds: ["a", "b", "c"] })), "Grouped by length");
  assert.equal(moveRefusal(move({ searching: true, target: between })), "Searching");
  assert.equal(moveRefusal(move({ groupEntries: "status", target: ownRow, targetIds: ["a", "b", "c"] })), "Grouped by status");
  assert.equal(moveRefusal(move({ groupEntries: "url", target: ownRow, targetIds: ["a", "b", "c"] })), "Grouped by URL context");
  assert.equal(moveRefusal(move({ groupEntries: "length", target: ownRow, targetIds: ["a", "b", "c"] })), "Grouped by length");
  // Another launchpad's own row still takes the move in every mode.
  for (const groupEntries of ["none", "status", "url", "length"]) {
    assert.equal(moveRefusal(move({ groupEntries, searching: true })), null, groupEntries);
  }
});
