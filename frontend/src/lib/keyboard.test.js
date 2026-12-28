import { test } from "node:test";
import assert from "node:assert/strict";
import { keyboardOf } from "./keyboard.js";

test("the keyboard's height counts from the page's bottom, with iOS's field bar, and its scroll from the top", () => {
  assert.deepEqual(keyboardOf({ height: 546, offsetTop: 0 }, 874), { height: 328 + 64, scroll: 0 });
  // iOS slid the page up to show the field: less of its bottom is covered.
  assert.deepEqual(keyboardOf({ height: 546, offsetTop: 200 }, 874), { height: 128 + 64, scroll: 200 });
  assert.deepEqual(keyboardOf({ height: 546, offsetTop: 340 }, 874), { height: 64, scroll: 340 });
  // No keyboard, only a hardware one's bar.
  assert.deepEqual(keyboardOf({ height: 810, offsetTop: 0 }, 874), { height: 0, scroll: 0 });
});
