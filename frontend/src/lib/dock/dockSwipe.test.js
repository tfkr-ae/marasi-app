import { test } from "node:test";
import assert from "node:assert/strict";
import { DISTANCE, FLICK_MIN } from "../ledger/drawerSwipe.js";
import { beginPager, movePager } from "../paneSwipe.js";
import { pullCommits, pullMode, pullTransform } from "./dockSwipe.js";

function swipe({ startX = 20, endX, startY = 300, endY = 300, ms = 200, steps = 4 }) {
  let gesture = beginPager({ x: startX, y: startY, time: 0 });
  for (let i = 1; i <= steps; i++) {
    gesture = movePager(gesture, {
      x: startX + ((endX - startX) * i) / steps,
      y: startY + ((endY - startY) * i) / steps,
      time: (ms * i) / steps,
    }).gesture;
  }
  return gesture;
}

test("a right swipe opens a collapsed dock, a left swipe closes an open one", () => {
  assert.equal(pullMode(swipe({ endX: 80 }), true), "open");
  assert.equal(pullMode(swipe({ startX: 200, endX: 120 }), false), "close");
});

test("a swipe the other way, or a vertical one, is not the dock's", () => {
  assert.equal(pullMode(swipe({ startX: 200, endX: 120 }), true), null);
  assert.equal(pullMode(swipe({ endX: 80 }), false), null);
  assert.equal(pullMode(swipe({ endX: 30, endY: 400 }), true), null);
});

test("a pull past DISTANCE commits, a short slow one springs back", () => {
  assert.equal(pullCommits("open", swipe({ endX: 20 + DISTANCE + 2, ms: 1000 })), true);
  assert.equal(pullCommits("open", swipe({ endX: 20 + FLICK_MIN - 2, ms: 1000 })), false);
  assert.equal(pullCommits("close", swipe({ startX: 200, endX: 200 - DISTANCE - 2, ms: 1000 })), true);
  assert.equal(pullCommits("close", swipe({ startX: 200, endX: 200 + DISTANCE + 2, ms: 1000 })), false);
});

test("a quick short flick commits", () => {
  assert.equal(pullCommits("open", swipe({ endX: 20 + FLICK_MIN + 4, ms: 40 })), true);
});

test("the panel follows the finger and never passes either edge", () => {
  assert.equal(pullTransform("open", 50), "translate3d(max(-100%, min(0px, calc(-100% + 50px))), 0, 0)");
  assert.equal(pullTransform("open", -10), "translate3d(max(-100%, min(0px, calc(-100% + 0px))), 0, 0)");
  assert.equal(pullTransform("close", -40), "translate3d(max(-100%, min(0px, -40px)), 0, 0)");
  assert.equal(pullTransform("close", 30), "translate3d(max(-100%, min(0px, 0px)), 0, 0)");
  assert.equal(pullTransform("open", 50, "open"), "translate3d(0, 0, 0)");
  assert.equal(pullTransform("close", -50, "closed"), "translate3d(-100%, 0, 0)");
});
