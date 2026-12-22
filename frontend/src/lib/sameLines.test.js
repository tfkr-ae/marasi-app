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
