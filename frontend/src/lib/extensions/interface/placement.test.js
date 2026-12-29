import { test } from "node:test";
import assert from "node:assert/strict";
import { holesIn } from "./placement.js";

test("a toast's part of the view is a hole, from the view's own corner, and one beside it is none", () => {
  const view = [76, 0, 1076, 700];
  assert.deepEqual(holesIn(view, [[900, 640, 1100, 690], [0, 100, 70, 200], [76, 700, 200, 800]]), [[824, 640, 1000, 690]]);
});
