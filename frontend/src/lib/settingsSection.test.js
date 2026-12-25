// Which Settings section a ?section= link opens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { settingsSection } from "./settingsSection.js";

const desktopIds = ["appearance", "updates", "about"];
const mobileIds = ["appearance", "about"];

test("a listed section opens", () => {
  assert.equal(settingsSection("about", desktopIds), "about");
  assert.equal(settingsSection("updates", desktopIds), "updates");
});

test("an unknown, hidden, or missing section opens nothing", () => {
  assert.equal(settingsSection("nope", desktopIds), null);
  assert.equal(settingsSection(null, desktopIds), null);
  assert.equal(settingsSection("updates", mobileIds), null);
});
