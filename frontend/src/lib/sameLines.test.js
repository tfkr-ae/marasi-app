import { test } from "node:test";
import assert from "node:assert/strict";
import { sameLines } from "./sameLines.js";

test("texts compare without the difference between line endings, and nothing else", () => {
  assert.equal(sameLines("a\r\nb", "a\nb"), true);
  assert.equal(sameLines("a\rb", "a\nb"), false);
  assert.equal(sameLines("a", "a "), false);
  assert.equal(sameLines(undefined, ""), true);
});

test("large texts compare the same way, however many come between", () => {
  const text = (end) => `${"line\r\n".repeat(30_000)}${end}`;
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 6; i++) {
      assert.equal(sameLines(text(i), text(i).replaceAll("\r\n", "\n")), true);
      assert.equal(sameLines(text(i), text(i + 1)), false);
    }
  }
});

test("a difference is found wherever it is, and only a line ending counts as none", () => {
  const large = "a\r\nb\n".repeat(40_000);
  assert.equal(sameLines(large, large.replaceAll("\r", "")), true);
  for (const at of [0, 3, 150_000]) {
    const other = `${large.slice(0, at)}x${large.slice(at)}`;
    assert.equal(sameLines(large, other), false);
    assert.equal(sameLines(other, large), false);
  }
  assert.equal(sameLines("a", "a\r\n"), false);
  assert.equal(sameLines("a\r", "a\n"), false);
});
