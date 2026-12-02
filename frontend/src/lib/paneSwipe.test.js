import { test } from "node:test";
import assert from "node:assert/strict";
import { AXIS_LOCK, DISTANCE, FLICK_MIN } from "./ledger/drawerSwipe.js";
import { EDGE_RESISTANCE, beginPager, dragOffset, endPager, movePager, tabsTakeSwipe, panesTakeSwipe } from "./paneSwipe.js";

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

// The Logbook record's phone tabs (Writeup | Evidence | Details) take a
// swipe only where nothing inside them pages it first.
test("the record's tabs leave a swipe on the stepper, its list, a text field or the sheet", () => {
  for (const on of ["stepper", "field", "sheet"]) {
    assert.equal(tabsTakeSwipe({ on, dx: -60 }), false, on);
    assert.equal(tabsTakeSwipe({ on, dx: 60 }), false, on);
  }
});

test("on the request panes the tabs take a swipe only past the first or last pane", () => {
  const panes = (paneIndex, dx) => tabsTakeSwipe({ on: "panes", dx, paneIndex, paneCount: 3 });
  assert.equal(panes(0, 60), true, "rightward past Request");
  assert.equal(panes(0, -60), false, "leftward on Request pages the panes");
  assert.equal(panes(1, 60), false);
  assert.equal(panes(1, -60), false);
  assert.equal(panes(2, -60), true, "leftward past Note");
  assert.equal(panes(2, 60), false, "rightward on Note pages the panes");
});

test("anywhere else the tabs take a swipe either way", () => {
  assert.equal(tabsTakeSwipe({ on: "other", dx: 60 }), true);
  assert.equal(tabsTakeSwipe({ on: "other", dx: -60 }), true);
});

test("a swipe the tabs take settles on the next tab, and never past either end", () => {
  const left = swipe({ endX: 200 - DISTANCE - 2, ms: 1000 }).gesture;
  const right = swipe({ endX: 200 + DISTANCE + 2, ms: 1000 }).gesture;
  // Past Note on Evidence goes to Details; past Request goes to Writeup.
  assert.equal(endPager(left, 1, 3), 2);
  assert.equal(endPager(right, 1, 3), 0);
  // Writeup has nothing before it, Details nothing after.
  assert.equal(endPager(right, 0, 3), 0);
  assert.equal(endPager(left, 2, 3), 2);
});

// The request's panes inside the record's tabs give the tabs the swipes
// the tabs take, and don't move under them.
test("inside the record's tabs the request panes leave the tabs' swipes alone", () => {
  const panes = (paneIndex, dx) => panesTakeSwipe({ dx, paneIndex, paneCount: 3, inTabs: true });
  assert.equal(panes(0, 60), false, "rightward on Request goes to the tabs");
  assert.equal(panes(2, -60), false, "leftward on Note goes to the tabs");
  assert.equal(panes(0, -60), true);
  assert.equal(panes(1, 60), true);
  assert.equal(panes(2, 60), true);
});

test("outside the record's tabs the request panes take every swipe, damped at the ends", () => {
  assert.equal(panesTakeSwipe({ dx: 60, paneIndex: 0, paneCount: 3, inTabs: false }), true);
  assert.equal(panesTakeSwipe({ dx: -60, paneIndex: 2, paneCount: 3, inTabs: false }), true);
});
