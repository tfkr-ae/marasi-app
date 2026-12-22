import test from "node:test";
import assert from "node:assert/strict";
import { changedGaps, changedRange } from "./gaps.js";

test("changed gaps are the places whose whitespace differs", () => {
  assert.deepEqual(changedGaps("a b;c", "a b;\nc"), [{ from: 4, to: 4, now: "\n" }]);
  assert.deepEqual(changedGaps("a b ", "a\nb"), [{ from: 1, to: 2, now: "\n" }, { from: 3, to: 4, now: "" }]);
  assert.equal(changedGaps("a b", "a c"), null);
  assert.equal(changedGaps("a b", "a b c"), null);
});

const changed = (text, pretty, ranges) => changedRange(text, changedGaps(text, pretty), ranges);

test("a range counts as changed only when its own whitespace did", () => {
  const text = 'a;"b c";d';
  const string = [[2, 7]];
  assert.equal(changed(text, 'a;\n"b c";\nd', string), null);
  assert.deepEqual(changed(text, 'a;"b  c";d', string), [2, 7]);
  assert.deepEqual(changed(text, 'a;"bc";d', string), [2, 7]);
  assert.deepEqual(changed(text, 'a;" b c";d', string), [2, 7]);
});

test("whitespace a range ends with is its own, what follows it isn't", () => {
  assert.equal(changed("//a \n\n b", "//a \nb", [[0, 4]]), null);
  assert.deepEqual(changed("//a \n\n b", "//a\nb", [[0, 4]]), [0, 4]);
  assert.deepEqual(changed('a;"b ', 'a;"b', [[2, 7]]), [2, 7]);
});
