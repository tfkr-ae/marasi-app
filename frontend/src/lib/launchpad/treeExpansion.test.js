import { test } from "node:test";
import assert from "node:assert/strict";
import { autoExpand, collapseAll, expandAll, isHostGroupOpen, revealEntry } from "./treeExpansion.js";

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

test("host groups default to open, honor collapse, and auto-expand while searching", () => {
  assert.equal(isHostGroupOpen({}, "host:api.test"), true);
  assert.equal(isHostGroupOpen({ "host:api.test": false }, "host:api.test"), false);
  assert.equal(isHostGroupOpen({ "host:api.test": false }, "host:api.test", { searching: true }), true);
});

test("expandAll, collapseAll, and revealEntry include enclosing host groups", () => {
  const hostedPads = [
    { ID: "lp1", Hosts: ["api.test"] },
    { ID: "lp2", Hosts: [] },
  ];
  const expanded = expandAll({
    launchpads: hostedPads,
    entriesByLaunchpad,
    groupLaunchpads: "host",
    groupEntries: "status",
    openHostGroups: { "host:api.test": false },
  });
  assert.deepEqual(expanded.openHostGroups, { "host:api.test": true, "no-host": true });

  // Flat mode leaves openHostGroups untouched on expandAll.
  const flatExpanded = expandAll({
    launchpads: hostedPads,
    entriesByLaunchpad,
    groupLaunchpads: "flat",
    groupEntries: "none",
    openHostGroups: { "host:api.test": false },
  });
  assert.deepEqual(flatExpanded.openHostGroups, { "host:api.test": false });

  // collapseAll closes every host group, launchpad, and entry folder.
  const collapsed = collapseAll({
    launchpads: hostedPads,
    entriesByLaunchpad,
    groupLaunchpads: "host",
    groupEntries: "status",
  });
  assert.deepEqual(collapsed.openHostGroups, { "host:api.test": false, "no-host": false });
  assert.deepEqual(collapsed.expanded, { lp1: false, lp2: false });

  // revealEntry opens the target's enclosing host group, launchpad, and status folder.
  const shown = revealEntry(
    {
      ...collapsed,
      launchpads: hostedPads,
      entriesByLaunchpad,
      groupLaunchpads: "host",
      groupEntries: "status",
    },
    "lp1",
    "c",
  );
  assert.deepEqual(shown.openHostGroups, { "host:api.test": true, "no-host": false });
  assert.deepEqual(shown.expanded, { lp1: true, lp2: false });
  assert.equal(shown.openGroups["lp1:status:404"], true);

  // revealEntry also opens the No host group for an empty/no-host launchpad.
  const shownNoHost = revealEntry(
    {
      ...collapsed,
      launchpads: hostedPads,
      entriesByLaunchpad,
      groupLaunchpads: "host",
      groupEntries: "none",
    },
    "lp2",
    "d",
  );
  assert.deepEqual(shownNoHost.openHostGroups, { "host:api.test": false, "no-host": true });
  assert.deepEqual(shownNoHost.expanded, { lp1: false, lp2: true });
});
