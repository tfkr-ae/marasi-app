import { test } from "node:test";
import assert from "node:assert/strict";
import { markerOffset } from "./messageEditor.js";

test("a text error's 1-based byte column marks its place in the line", () => {
  const line = '3:LEN {"é" x}';
  // Byte column 13: past `3:LEN {"é" ` (é is two bytes), at the x.
  assert.equal(line[markerOffset(line, 13)], "x");
  assert.equal(markerOffset(line, 1), 0);
});

test("a column past the end of its line stays inside the line", () => {
  assert.equal(markerOffset("1:VARINT 1", 99), 10);
  assert.equal(markerOffset("", 1), 0);
});
