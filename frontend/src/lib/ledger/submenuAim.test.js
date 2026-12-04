import { test } from "node:test";
import assert from "node:assert/strict";
import { headsInto } from "./submenuAim.js";

// A submenu opened to the right of a menu whose right edge is at x = 300,
// level with rows from y = 100 down.
const right = { left: 300, top: 100, right: 588, bottom: 400 };
// The same submenu opened to the left of a menu whose left edge is at 600.
const left = { left: 312, top: 100, right: 600, bottom: 400 };

test("a diagonal move toward the submenu heads into it, across sibling rows", () => {
  assert.equal(headsInto({ x: 150, y: 110 }, { x: 170, y: 140 }, right), true);
  assert.equal(headsInto({ x: 150, y: 300 }, { x: 170, y: 270 }, right), true);
});

test("a move straight down the menu does not head into the submenu", () => {
  assert.equal(headsInto({ x: 150, y: 110 }, { x: 150, y: 140 }, right), false);
});

test("a move away from the submenu does not head into it", () => {
  assert.equal(headsInto({ x: 150, y: 110 }, { x: 130, y: 112 }, right), false);
});

test("a little wobble along the row still counts", () => {
  assert.equal(headsInto({ x: 150, y: 110 }, { x: 150, y: 111 }, right), true);
});

test("the submenu's top and bottom have some slack", () => {
  assert.equal(headsInto({ x: 280, y: 110 }, { x: 290, y: 90 }, right), true);
  assert.equal(headsInto({ x: 280, y: 110 }, { x: 290, y: 40 }, right), false);
});

test("a leftward submenu is reached by moving left", () => {
  assert.equal(headsInto({ x: 700, y: 110 }, { x: 680, y: 140 }, left, true), true);
  assert.equal(headsInto({ x: 700, y: 110 }, { x: 720, y: 140 }, left, true), false);
});

test("a pointer already at the panel's edge reaches it", () => {
  assert.equal(headsInto({ x: 290, y: 150 }, { x: 301, y: 160 }, right), true);
});

test("a slow move straight down, a few px at a time, does not head into the submenu", () => {
  assert.equal(headsInto({ x: 285, y: 122 }, { x: 285, y: 130 }, { left: 385, top: 81, right: 673, bottom: 239 }), false);
});
