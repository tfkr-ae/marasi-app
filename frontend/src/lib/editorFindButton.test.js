import { test } from "node:test";
import assert from "node:assert/strict";
import { showsFindButton } from "./editorFindButton.js";

const root = (...classes) => ({ classList: { contains: (name) => classes.includes(name) } });

test("editors get the find button only in the iOS or Android app", () => {
  assert.equal(showsFindButton(root("mobile", "ios")), true);
  assert.equal(showsFindButton(root("mobile", "android")), true);
  assert.equal(showsFindButton(root()), false);
  assert.equal(showsFindButton(null), false);
});

test("the desktop gets no touch find; a phone gets the button, the top panel and touch sizes", async () => {
  const { touchFind } = await import("./editorFindButton.js");
  assert.deepEqual(touchFind(true, false), []);
  assert.equal(touchFind(true, true).length, 4);
  assert.notEqual(touchFind(true, true)[1], touchFind(false, true)[1]);
  assert.equal(touchFind(true, true, false).length, 2);
});

test("the text stops short of the find button", async () => {
  const { findButtonStyles } = await import("./editorFindButton.js");
  const button = findButtonStyles[".cm-find-button"];
  assert.equal(
    findButtonStyles[".cm-content"].paddingRight,
    `calc(${button.width} + 2 * ${button.right})`,
  );
});
