import { test } from "node:test";
import assert from "node:assert/strict";
import { autoExpand, collapseAll, expandAll, revealEntry } from "./treeExpansion.js";

const launchpads = [{ ID: "lp1" }, { ID: "lp2" }];
const entriesByLaunchpad = {
  lp1: [{ ID: "a", StatusCode: 200 }, { ID: "b", StatusCode: 200 }, { ID: "c", StatusCode: 404 }],
  lp2: [{ ID: "d", StatusCode: 200 }, { ID: "e", StatusCode: 0 }],
};

test("expand all opens every launchpad", () => {
  const { expanded } = expandAll({ launchpads, entriesByLaunchpad, groupEntries: "none" });
  assert.deepEqual(expanded, { lp1: true, lp2: true });
});

test("expand all with groupEntries status also opens every status folder", () => {
  const { openGroups } = expandAll({ launchpads, entriesByLaunchpad, groupEntries: "status" });
  assert.deepEqual(openGroups, {
    "lp1:status:200": true,
    "lp1:status:404": true,
    "lp2:status:200": true,
    "lp2:status:pending": true,
  });
});

test("expand all keeps folder choices when in entry order mode", () => {
  const openGroups = { "lp1:status:404": false };
  const result = expandAll({ launchpads, entriesByLaunchpad, groupEntries: "none", openGroups });
  assert.deepEqual(result.openGroups, { "lp1:status:404": false });
});

test("collapse all closes every launchpad and every active group folder", () => {
  const result = collapseAll({ launchpads, entriesByLaunchpad, groupEntries: "status" });
  assert.deepEqual(result.expanded, { lp1: false, lp2: false });
  assert.deepEqual(result.openGroups, {
    "lp1:status:200": false,
    "lp1:status:404": false,
    "lp2:status:200": false,
    "lp2:status:pending": false,
  });
});

test("collapse all also closes previously tracked folders across modes", () => {
  const result = collapseAll({
    launchpads,
    entriesByLaunchpad,
    groupEntries: "none",
    openGroups: { "lp1:status:200": true },
  });
  assert.deepEqual(result.expanded, { lp1: false, lp2: false });
  assert.deepEqual(result.openGroups, { "lp1:status:200": false });
});

test("the selected launchpad opens on its own the first time it is selected", () => {
  assert.deepEqual(autoExpand({ lp2: false }, "lp1"), { lp2: false, lp1: true });
});

test("collapse all sticks: the selected launchpad does not reopen itself", () => {
  const { expanded } = collapseAll({ launchpads, entriesByLaunchpad, groupEntries: "none" });
  assert.deepEqual(autoExpand(expanded, "lp1"), { lp1: false, lp2: false });
});

test("auto-expand with nothing selected changes nothing", () => {
  const expanded = { lp1: false };
  assert.equal(autoExpand(expanded, null), expanded);
});

test("revealing an entry opens its launchpad and its status folder, even after collapse all", () => {
  const collapsed = collapseAll({ launchpads, entriesByLaunchpad, groupEntries: "status" });
  const shown = revealEntry({ ...collapsed, entriesByLaunchpad, groupEntries: "status" }, "lp1", "c");
  assert.deepEqual(shown.expanded, { lp1: true, lp2: false });
  assert.deepEqual(shown.openGroups, {
    "lp1:status:200": false,
    "lp1:status:404": true,
    "lp2:status:200": false,
    "lp2:status:pending": false,
  });
});

test("revealing the first entry opens its status folder like any other", () => {
  const closed = { expanded: { lp1: false }, openGroups: { "lp1:status:200": false }, entriesByLaunchpad };
  assert.deepEqual(revealEntry({ ...closed, groupEntries: "status" }, "lp1", "a").openGroups, { "lp1:status:200": true });
});

test("revealing an ungrouped entry opens no folder", () => {
  const closed = { expanded: { lp1: false }, openGroups: { "lp1:status:200": false }, entriesByLaunchpad };
  assert.deepEqual(revealEntry({ ...closed, groupEntries: "none" }, "lp1", "b").openGroups, { "lp1:status:200": false });
  assert.deepEqual(revealEntry({ ...closed, groupEntries: "none" }, "lp1", "b").expanded, { lp1: true });
});

test("expand all, collapse all and revealEntry handle length buckets and unanswered folders", () => {
  const lengthEntries = {
    lp1: [
      { ID: "a", StatusCode: 204, Length: "0" },
      { ID: "b", StatusCode: 200, Length: "2048" },
      { ID: "c", StatusCode: -1, Length: "0" },
    ],
    lp2: [{ ID: "d", StatusCode: 0, Length: "0" }],
  };
  const launches = { c: { Status: "failed" }, d: { Status: "pending" } };
  const launchFor = (entry) => launches[entry.ID] ?? null;

  const opened = expandAll({ launchpads, entriesByLaunchpad: lengthEntries, groupEntries: "length", launchFor });
  assert.deepEqual(opened.openGroups, {
    "lp1:length:0 B": true,
    "lp1:length:1 – 4 KB": true,
    "lp1:length:failed": true,
    "lp2:length:pending": true,
  });

  const collapsed = collapseAll({ launchpads, entriesByLaunchpad: lengthEntries, groupEntries: "length", launchFor });
  assert.deepEqual(collapsed.expanded, { lp1: false, lp2: false });
  assert.deepEqual(collapsed.openGroups, {
    "lp1:length:0 B": false,
    "lp1:length:1 – 4 KB": false,
    "lp1:length:failed": false,
    "lp2:length:pending": false,
  });

  const shown = revealEntry({ ...collapsed, entriesByLaunchpad: lengthEntries, groupEntries: "length", launchFor }, "lp1", "b");
  assert.deepEqual(shown.expanded, { lp1: true, lp2: false });
  assert.deepEqual(shown.openGroups, {
    "lp1:length:0 B": false,
    "lp1:length:1 – 4 KB": true,
    "lp1:length:failed": false,
    "lp2:length:pending": false,
  });
});
