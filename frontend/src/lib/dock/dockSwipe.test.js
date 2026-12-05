import { test } from "node:test";
import assert from "node:assert/strict";
import { DISTANCE, FLICK_MIN } from "../ledger/drawerSwipe.js";
import { beginPager, movePager } from "../paneSwipe.js";
import { overlayStyles, pullCommits, pullMode, pullTransform, pushReveal, pushStyles } from "./dockSwipe.js";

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

test("a wide pull pushes the page: the panel grows from the strip and the strip fades", () => {
  const sizes = { strip: 44, panel: 320 };
  assert.deepEqual(pushReveal("open", 0, sizes), { shown: 44, hidden: 276, stripOpacity: 1 });
  assert.deepEqual(pushReveal("open", 96, sizes), { shown: 140, hidden: 180, stripOpacity: 0 });
  assert.equal(pushReveal("open", -50, sizes).shown, 44);
  assert.equal(pushReveal("open", 999, sizes).shown, 320);
  assert.deepEqual(pushReveal("close", 0, sizes), { shown: 320, hidden: 0, stripOpacity: 0 });
  assert.equal(pushReveal("close", -300, sizes).stripOpacity, 1);
  assert.equal(pushReveal("close", 40, sizes).shown, 320);
});

test("a released wide pull rests open at the panel's width or closed at the strip's", () => {
  const sizes = { strip: 36, panel: 224 };
  assert.equal(pushReveal("open", 20, { ...sizes, settle: "open" }).shown, 224);
  assert.equal(pushReveal("open", 20, { ...sizes, settle: "closed" }).shown, 36);
  assert.equal(pushReveal("close", -20, { ...sizes, settle: "open" }).hidden, 0);
});

test("a wide pull's styles tuck the panel under the strip at its edge", () => {
  const reveal = pushReveal("open", 50, { strip: 36, panel: 224 });
  const left = pushStyles(reveal, "left", 36);
  assert.match(left.panel, /margin-left: -174px; clip-path: inset\(0 0 0 138px\)/);
  assert.match(left.strip, /opacity: 0\.47/);
  assert.doesNotMatch(left.panel, /transition/);
  const right = pushStyles(reveal, "right", 36, 180);
  assert.match(right.panel, /margin-right: -174px; clip-path: inset\(0 138px 0 0\)/);
  assert.match(right.panel, /transition: margin-right 180ms ease-out/);
});

test("an overlay pull slides the panel over the page from off its edge", () => {
  const sizes = { strip: 36, panel: 224 };
  const start = overlayStyles(pushReveal("open", 0, sizes), "left", sizes);
  assert.equal(start.progress, 0);
  assert.match(start.panel, /translate3d\(-224px, 0, 0\)/);
  const half = overlayStyles(pushReveal("open", 94, sizes), "right", sizes, 180);
  assert.equal(half.progress, 0.5);
  assert.match(half.panel, /translate3d\(112px, 0, 0\); transition: transform 180ms ease-out/);
  const open = overlayStyles(pushReveal("close", 0, sizes), "left", sizes);
  assert.equal(open.progress, 1);
  assert.match(open.panel, /translate3d\(0px, 0, 0\)/);
  assert.doesNotMatch(open.panel, /transition/);
});
