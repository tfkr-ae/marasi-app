// Settings reopens where the researcher left it.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { forgetSettings, recallSettings, rememberSettings, settingsView } from "./settingsMemory.js";

const ids = ["appearance", "editing", "protobuf", "about"];

beforeEach(forgetSettings);

test("before any section is opened, Settings opens the list at the default", () => {
  const view = settingsView(recallSettings(), ids);
  assert.equal(view.section, "appearance");
  assert.equal(view.listing, true);
  assert.equal(view.opened, false);
});

test("an opened section comes back, with the list or the section on show", () => {
  rememberSettings({ section: "editing", opened: true, listing: false, sectionScroll: 240 });
  let view = settingsView(recallSettings(), ids);
  assert.equal(view.section, "editing");
  assert.equal(view.listing, false);
  assert.equal(view.sectionScroll, 240);
  assert.equal(view.opened, true);

  rememberSettings({ listing: true, listScroll: 80 });
  view = settingsView(recallSettings(), ids);
  assert.equal(view.section, "editing");
  assert.equal(view.listing, true);
  assert.equal(view.listScroll, 80);
});

test("the desktop's section and scroll come back without a phone-width open", () => {
  rememberSettings({ section: "about", sectionScroll: 120 });
  const view = settingsView(recallSettings(), ids);
  assert.equal(view.section, "about");
  assert.equal(view.sectionScroll, 120);
  assert.equal(view.opened, false);
});

test("Protobuf Schemas keeps its open schema or add pane", () => {
  rememberSettings({ section: "protobuf", listing: false, schema: "greeter.proto" });
  assert.equal(settingsView(recallSettings(), ids).schema, "greeter.proto");
  rememberSettings({ schema: null, adding: true });
  assert.equal(settingsView(recallSettings(), ids).adding, true);
});

test("another section drops a stale schema", () => {
  rememberSettings({ section: "about", listing: false, schema: "greeter.proto", adding: true });
  const view = settingsView(recallSettings(), ids);
  assert.equal(view.schema, null);
  assert.equal(view.adding, false);
});

test("a section no longer listed falls back to the list", () => {
  rememberSettings({ section: "updates", opened: true, listing: false, sectionScroll: 300, listScroll: 40 });
  const view = settingsView(recallSettings(), ids);
  assert.equal(view.section, "appearance");
  assert.equal(view.listing, true);
  assert.equal(view.sectionScroll, 0);
  assert.equal(view.listScroll, 40);
  assert.equal(view.opened, false);
});
