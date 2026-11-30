import { test } from "node:test";
import assert from "node:assert/strict";
import { AXIS_LOCK, DISTANCE, FLICK_MIN } from "./ledger/drawerSwipe.js";
import { EDGE_RESISTANCE, beginPager, dragOffset, endPager, movePager } from "./paneSwipe.js";

/** Moves from startX to endX in `steps` even steps over `ms`. */
function swipe({ startX = 200, endX, startY = 300, endY = 300, ms = 200, steps = 4 }) {
  let gesture = beginPager({ x: startX, y: startY, time: 0 });
  let prevented = false;
  for (let i = 1; i <= steps; i++) {
    const step = movePager(gesture, {
      x: startX + ((endX - startX) * i) / steps,
      y: startY + ((endY - startY) * i) / steps,
      time: (ms * i) / steps,
    });
    gesture = step.gesture;
    prevented ||= step.preventDefault;
  }
  return { gesture, prevented };
}

test("a left swipe past DISTANCE moves to the next pane", () => {
  const { gesture, prevented } = swipe({ endX: 200 - DISTANCE - 2, ms: 1000 });
  assert.equal(prevented, true);
  assert.equal(endPager(gesture, 0, 3), 1);
  assert.equal(endPager(gesture, 1, 3), 2);
});

test("a right swipe moves to the previous pane", () => {
  const { gesture } = swipe({ endX: 200 + DISTANCE + 2, ms: 1000 });
  assert.equal(endPager(gesture, 2, 3), 1);
});

test("a swipe never pages past either end", () => {
  assert.equal(endPager(swipe({ endX: 100 }).gesture, 2, 3), 2);
  assert.equal(endPager(swipe({ endX: 300 }).gesture, 0, 3), 0);
});

test("a short slow drag stays on its pane", () => {
  const { gesture } = swipe({ endX: 200 - FLICK_MIN + 2, ms: 1000 });
  assert.equal(endPager(gesture, 1, 3), 1);
});

test("a fast short flick pages", () => {
  const { gesture } = swipe({ endX: 200 - FLICK_MIN - 4, ms: 40, steps: 2 });
  assert.equal(endPager(gesture, 0, 3), 1);
});

test("a vertical drag is left to the page", () => {
  const { gesture, prevented } = swipe({ endX: 210, endY: 400 });
  assert.equal(prevented, false);
  assert.equal(gesture.axis, "y");
  assert.equal(endPager(gesture, 1, 3), 1);
  assert.equal(dragOffset(gesture, 1, 3), 0);
});

test("a move inside AXIS_LOCK decides nothing", () => {
  const { gesture, prevented } = swipe({ endX: 200 - AXIS_LOCK + 1, steps: 1 });
  assert.equal(prevented, false);
  assert.equal(gesture.axis, null);
});

test("the drag follows the finger, damped past either end", () => {
  const { gesture } = swipe({ endX: 140 });
  assert.equal(dragOffset(gesture, 1, 3), -60);
  assert.equal(dragOffset(gesture, 2, 3), -60 * EDGE_RESISTANCE);
  const back = swipe({ endX: 260 }).gesture;
  assert.equal(dragOffset(back, 0, 3), 60 * EDGE_RESISTANCE);
});
