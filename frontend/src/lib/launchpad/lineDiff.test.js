import { test } from "node:test";
import assert from "node:assert/strict";
import { lineDiff } from "./lineDiff.js";

// The texts a list of changes leaves out must be the same on both sides.
function check(a, b, changes) {
  let atA = 0;
  let atB = 0;
  for (const { fromA, toA, fromB, toB } of changes) {
    assert.ok(fromA >= atA && toA >= fromA && fromB >= atB && toB >= fromB, "changes are in order");
    assert.equal(a.slice(atA, fromA), b.slice(atB, fromB));
    atA = toA;
    atB = toB;
  }
  assert.equal(a.slice(atA), b.slice(atB));
}

const removed = (a, changes) => changes.map(({ fromA, toA }) => a.slice(fromA, toA));
const added = (b, changes) => changes.map(({ fromB, toB }) => b.slice(fromB, toB));

function diffOf(a, b) {
  const result = lineDiff(a, b);
  check(a, b, result.changes);
  return result;
}

test("equal texts have no changes", () => {
  assert.deepEqual(diffOf("a\nb", "a\nb"), { changes: [], precise: true });
});

test("only the changed part of a changed line is a change", () => {
  const { changes, precise } = diffOf('{\n  "id": 1,\n  "on": true\n}', '{\n  "id": 2,\n  "on": true\n}');
  assert.equal(changes.length, 1);
  assert.equal(changes[0].fromA, 10);
  assert.equal(precise, true);
});

test("lines added or removed at either end, with and without a last newline", () => {
  for (const [a, b] of [
    ["x", "x\ny"],
    ["x\ny", "x"],
    ["y", "x\ny"],
    ["x\n", "x\ny\n"],
    ["x\n", "x"],
    ["", "x\ny"],
    ["x\ny", ""],
    ["a\nx", "b\nx\n"],
  ]) {
    diffOf(a, b);
    diffOf(b, a);
  }
});

test("edits spread over a long text stay as many small changes", () => {
  const lines = Array.from({ length: 30_000 }, (_, i) => (i % 3 ? "  }," : `  "id": ${i},`));
  const edited = lines.map((line, i) => (i % 3000 === 1500 ? '  "id": "changed",' : line));
  const a = lines.join("\n");
  const b = edited.join("\n");
  const { changes, precise } = diffOf(a, b);
  assert.equal(precise, true);
  assert.ok(removed(a, changes).join("").length < 100);
  assert.ok(added(b, changes).join("").length < 200);
});

test("repeated lines without a unique one between them are still matched", () => {
  const block = ["{", "  1", "}", "{", "  2", "}"];
  const a = [...block, ...block, ...block].join("\n");
  const b = [...block, "{", ...block, ...block.slice(3)].join("\n");
  const { changes } = diffOf(a, b);
  assert.ok(removed(a, changes).join("").length <= 12);
});

test("random edits always leave equal text between the changes", () => {
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let round = 0; round < 400; round++) {
    const a = Array.from({ length: random(12) }, () => "abc"[random(3)].repeat(random(3)));
    const b = a.flatMap((line) => [[], [line], [line, "new"], ["c"], [line]][random(5)]);
    diffOf(a.join("\n"), b.join("\n"));
  }
});

test("texts with too little in common come back as one inexact block", () => {
  const a = Array.from({ length: 5000 }, (_, i) => `a${i}`).join("\n");
  const b = Array.from({ length: 5000 }, (_, i) => `b${i}`).join("\n");
  assert.equal(diffOf(a, b).precise, false);
});
