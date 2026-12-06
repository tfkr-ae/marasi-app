import { test } from "node:test";
import assert from "node:assert/strict";
import { WINDOW_TABS, windowTabsFrom, windowTabsShown } from "./windowTabs.js";

test("Window tabs offers Follow system, Always and Never", () => {
  assert.deepEqual(WINDOW_TABS.map(([id]) => id), ["system", "always", "never"]);
});

test("a saved Window tabs choice reads back, and anything else follows the system", () => {
  for (const id of ["system", "always", "never"]) assert.equal(windowTabsFrom(id), id);
  for (const value of [undefined, "", "sideways"]) assert.equal(windowTabsFrom(value), "system");
});

test("Window tabs shows only where connection windows open on macOS", () => {
  assert.equal(windowTabsShown(true, "darwin"), true);
  assert.equal(windowTabsShown(true, "windows"), false);
  assert.equal(windowTabsShown(true, "linux"), false);
  assert.equal(windowTabsShown(false, "darwin"), false);
});
