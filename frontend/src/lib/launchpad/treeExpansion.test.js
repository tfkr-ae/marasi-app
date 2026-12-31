import { test } from "node:test";
import assert from "node:assert/strict";
import { autoExpand, collapseAll, expandAll, isHostGroupOpen, revealEntry, revealLaunchpad } from "./treeExpansion.js";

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

const urlLaunchpads = [{ ID: "lp1" }, { ID: "lp2" }, { ID: "lp3" }];
const urlEntriesByLaunchpad = {
  lp1: [
    { ID: "a", Host: "api.test", Path: "/api/v1/users/42" },
    { ID: "b", Host: "api.test", Path: "/api/v1/orders/7" },
  ],
  lp2: [
    { ID: "c", Host: "a.test", Path: "/v1/items/1" },
    { ID: "d", Host: "b.test", Path: "/login" },
  ],
  lp3: [{ ID: "e", Host: "only.test", Path: "/health" }],
};

test("expand all and collapse all cover every nested URL context folder (single-host, multi-host, and single-folder)", () => {
  const opened = expandAll({
    launchpads: urlLaunchpads,
    entriesByLaunchpad: urlEntriesByLaunchpad,
    groupEntries: "url",
  });
  assert.deepEqual(opened.expanded, { lp1: true, lp2: true, lp3: true });
  assert.deepEqual(opened.openGroups, {
    "lp1:url:/api/v1": true,
    "lp1:url:/api/v1/orders/{int}": true,
    "lp1:url:/api/v1/users/{int}": true,
    "lp2:url:a.test": true,
    "lp2:url:a.test/v1/items/{int}": true,
    "lp2:url:b.test": true,
    "lp2:url:b.test/login": true,
    "lp3:url:/health": true,
  });

  const closed = collapseAll({
    launchpads: urlLaunchpads,
    entriesByLaunchpad: urlEntriesByLaunchpad,
    groupEntries: "url",
    openGroups: opened.openGroups,
  });
  assert.deepEqual(closed.expanded, { lp1: false, lp2: false, lp3: false });
  assert.deepEqual(closed.openGroups, {
    "lp1:url:/api/v1": false,
    "lp1:url:/api/v1/orders/{int}": false,
    "lp1:url:/api/v1/users/{int}": false,
    "lp2:url:a.test": false,
    "lp2:url:a.test/v1/items/{int}": false,
    "lp2:url:b.test": false,
    "lp2:url:b.test/login": false,
    "lp3:url:/health": false,
  });
});

test("revealing an entry in URL context opens its launchpad and every nested ancestor folder, leaving siblings closed", () => {
  const collapsed = collapseAll({
    launchpads: urlLaunchpads,
    entriesByLaunchpad: urlEntriesByLaunchpad,
    groupEntries: "url",
  });

  const singleHost = revealEntry(
    { ...collapsed, entriesByLaunchpad: urlEntriesByLaunchpad, groupEntries: "url" },
    "lp1",
    "a",
  );
  assert.equal(singleHost.expanded.lp1, true);
  assert.equal(singleHost.openGroups["lp1:url:/api/v1"], true);
  assert.equal(singleHost.openGroups["lp1:url:/api/v1/users/{int}"], true);
  assert.equal(singleHost.openGroups["lp1:url:/api/v1/orders/{int}"], false);

  const multiHost = revealEntry(
    { ...collapsed, entriesByLaunchpad: urlEntriesByLaunchpad, groupEntries: "url" },
    "lp2",
    "c",
  );
  assert.equal(multiHost.expanded.lp2, true);
  assert.equal(multiHost.openGroups["lp2:url:a.test"], true);
  assert.equal(multiHost.openGroups["lp2:url:a.test/v1/items/{int}"], true);
  assert.equal(multiHost.openGroups["lp2:url:b.test"], false);
  assert.equal(multiHost.openGroups["lp2:url:b.test/login"], false);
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

test("revealLaunchpad and revealEntry with null entryId open collapsed host groups for empty or newly created launchpads", () => {
  const hostedPads = [
    { ID: "lp1", Hosts: ["api.test"] },
    { ID: "lp2", Hosts: [] },
  ];
  const collapsed = collapseAll({
    launchpads: hostedPads,
    entriesByLaunchpad: { lp1: entriesByLaunchpad.lp1, lp2: [] },
    groupLaunchpads: "host",
    groupEntries: "status",
  });

  // Creating or jumping to an empty launchpad opens No host and expands the launchpad.
  const revealedEmpty = revealLaunchpad(
    { ...collapsed, launchpads: hostedPads, groupLaunchpads: "host" },
    "lp2",
  );
  assert.deepEqual(revealedEmpty.openHostGroups, { "host:api.test": false, "no-host": true });
  assert.deepEqual(revealedEmpty.expanded, { lp1: false, lp2: true });
  assert.deepEqual(revealedEmpty.openGroups, collapsed.openGroups);

  // revealEntry with entryId = null delegates cleanly to revealLaunchpad.
  const revealedViaNull = revealEntry(
    {
      ...collapsed,
      launchpads: hostedPads,
      entriesByLaunchpad: { lp1: entriesByLaunchpad.lp1, lp2: [] },
      groupLaunchpads: "host",
      groupEntries: "status",
    },
    "lp1",
    null,
  );
  assert.deepEqual(revealedViaNull.openHostGroups, { "host:api.test": true, "no-host": false });
  assert.deepEqual(revealedViaNull.expanded, { lp1: true, lp2: false });
  assert.deepEqual(revealedViaNull.openGroups, collapsed.openGroups);

  // Flat mode leaves openHostGroups untouched.
  const revealedFlat = revealLaunchpad(
    { ...collapsed, launchpads: hostedPads, groupLaunchpads: "flat" },
    "lp2",
  );
  assert.deepEqual(revealedFlat.openHostGroups, collapsed.openHostGroups);
  assert.deepEqual(revealedFlat.expanded, { lp1: false, lp2: true });
});

test("host groups compose with nested URL context folders across expandAll, collapseAll, and revealEntry", () => {
  const hostedUrlPads = [
    { ID: "lp1", Hosts: ["api.test"] },
    { ID: "lp2", Hosts: ["a.test", "b.test"] },
    { ID: "lp3", Hosts: ["only.test"] },
  ];

  const expanded = expandAll({
    launchpads: hostedUrlPads,
    entriesByLaunchpad: urlEntriesByLaunchpad,
    groupLaunchpads: "host",
    groupEntries: "url",
    openHostGroups: { "host:api.test": false },
  });
  assert.deepEqual(expanded.openHostGroups, {
    "host:api.test": true,
    "host:a.test": true,
    "host:only.test": true,
  });
  assert.equal(expanded.openGroups["lp1:url:/api/v1"], true);
  assert.equal(expanded.openGroups["lp1:url:/api/v1/users/{int}"], true);
  assert.equal(expanded.openGroups["lp2:url:a.test/v1/items/{int}"], true);

  const collapsed = collapseAll({
    launchpads: hostedUrlPads,
    entriesByLaunchpad: urlEntriesByLaunchpad,
    groupLaunchpads: "host",
    groupEntries: "url",
    openGroups: expanded.openGroups,
    openHostGroups: expanded.openHostGroups,
  });
  assert.deepEqual(collapsed.openHostGroups, {
    "host:api.test": false,
    "host:a.test": false,
    "host:only.test": false,
  });
  assert.equal(collapsed.openGroups["lp1:url:/api/v1"], false);

  const revealed = revealEntry(
    {
      ...collapsed,
      launchpads: hostedUrlPads,
      entriesByLaunchpad: urlEntriesByLaunchpad,
      groupLaunchpads: "host",
      groupEntries: "url",
    },
    "lp1",
    "a",
  );
  assert.deepEqual(revealed.openHostGroups, {
    "host:api.test": true,
    "host:a.test": false,
    "host:only.test": false,
  });
  assert.equal(revealed.expanded.lp1, true);
  assert.equal(revealed.expanded.lp2, false);
  assert.equal(revealed.openGroups["lp1:url:/api/v1"], true);
  assert.equal(revealed.openGroups["lp1:url:/api/v1/users/{int}"], true);
  assert.equal(revealed.openGroups["lp1:url:/api/v1/orders/{int}"], false);
});
