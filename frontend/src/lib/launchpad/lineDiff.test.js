import { test } from "node:test";
import assert from "node:assert/strict";
import { COARSE_LIMIT, lineDiff } from "./lineDiff.js";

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
  assert.deepEqual(diffOf("a\nb", "a\nb"), { changes: [], precise: true, coarse: false, changedLines: 0 });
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
  const { changes, precise, changedLines } = diffOf(a, b);
  assert.equal(precise, false);
  assert.deepEqual(changes, [{ fromA: 0, toA: a.length, fromB: 0, toB: b.length }]);
  assert.equal(changedLines, 5000);
});

test("an edited line counts once, and each stretch by its longer side", () => {
  assert.equal(diffOf("a\nb\nc", "a\nB\nc").changedLines, 1);
  assert.equal(diffOf("a\nc", "a\nx\ny\nc").changedLines, 2);
  assert.equal(diffOf("a\nb1\nb2\nc\nd", "a\nB\nc\nD").changedLines, 3);
  assert.equal(diffOf("a", "a\nb").changedLines, 1);
  assert.equal(diffOf("", "a").changedLines, 1);
});

// Each record's second line changes in two places: "User 1" to "Used 1!".
const records = (count, name) => Array.from({ length: count }, (_, i) => `{\n  "name": "${name(i)}"\n  "id": ${i}\n}`).join("\n");

test("a line's changes are marked apart, until there are too many to draw at once", () => {
  const few = [records(10, (i) => `User ${i}`), records(10, (i) => `Used ${i}!`)];
  assert.equal(diffOf(...few).changes.length, 20);
  assert.equal(diffOf(...few).coarse, false);

  const lines = COARSE_LIMIT;
  const many = [records(lines, (i) => `User ${i}`), records(lines, (i) => `Used ${i}!`)];
  const { changes, precise, coarse, changedLines } = diffOf(...many);
  assert.equal(coarse, true);
  assert.equal(changes.length, lines);
  assert.equal(changedLines, lines);
  assert.equal(precise, true);
  // From the first change in the line to the last, and no further.
  assert.equal(removed(many[0], changes)[7], "r 7");
  assert.equal(added(many[1], changes)[7], "d 7!");
});

test("a long block with too little in common breaks at lines that are equal", () => {
  const a = Array.from({ length: 10_000 }, (_, i) => (i % 5 ? `a${i}` : "  },"));
  const b = Array.from({ length: 14_000 }, (_, i) => (i % 7 ? `b${i}` : "  },"));
  const { changes, precise, changedLines } = diffOf(a.join("\n"), b.join("\n"));
  assert.equal(precise, false);
  const longest = Math.max(...added(b.join("\n"), changes).map((text) => text.split("\n").length));
  assert.ok(longest < 1200, `${longest} lines in one block`);
  assert.ok(changedLines > 13_900 && changedLines < 14_000);
});
