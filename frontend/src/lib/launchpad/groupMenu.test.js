import { test } from "node:test";
import assert from "node:assert/strict";
import {
  effectiveLaunchpadGroup,
  groupMenuModel,
  HOSTS_UNSUPPORTED_HINT,
  isGroupingActive,
  toggleHostGrouping,
  toggleStatusGrouping,
} from "./groupMenu.js";

test("grouping is active whenever either axis differs from Flat + Entry order", () => {
  assert.equal(isGroupingActive({ groupLaunchpads: "flat", groupEntries: "none" }), false);
  assert.equal(isGroupingActive({ groupLaunchpads: "host", groupEntries: "none" }), true);
  assert.equal(isGroupingActive({ groupLaunchpads: "flat", groupEntries: "status" }), true);
  assert.equal(isGroupingActive({ groupLaunchpads: "flat", groupEntries: "url" }), true);
  assert.equal(isGroupingActive({ groupLaunchpads: "flat", groupEntries: "length" }), true);
  assert.equal(isGroupingActive({ groupLaunchpads: "host", groupEntries: "status" }), true);
});

test("groupMenuModel builds Launchpads (Flat, Host) and Entries radio sections and routes selections", () => {
  const seen = [];
  const menu = groupMenuModel({
    groupLaunchpads: "host",
    groupEntries: "status",
    hostsSupported: true,
    onLaunchpadsChange: (value) => seen.push(["launchpads", value]),
    onEntriesChange: (value) => seen.push(["entries", value]),
  });

  assert.deepEqual(
    menu.sections.map((section) => [section.id, section.label, section.value, section.options]),
    [
      [
        "launchpads",
        "Launchpads",
        "host",
        [
          { value: "flat", label: "Flat" },
          { value: "host", label: "Host" },
        ],
      ],
      [
        "entries",
        "Entries",
        "status",
        [
          { value: "none", label: "Entry order" },
          { value: "status", label: "Status" },
          { value: "url", label: "URL context" },
          { value: "length", label: "Length" },
        ],
      ],
    ],
  );

  menu.sections[0].onChange("flat");
  menu.sections[1].onChange("url");
  menu.sections[1].onChange("length");
  assert.deepEqual(seen, [
    ["launchpads", "flat"],
    ["entries", "url"],
    ["entries", "length"],
  ]);
});

test("groupMenuModel disables Host with update hint and falls back effective value to flat on older Marasi", () => {
  const menu = groupMenuModel({
    groupLaunchpads: "host",
    groupEntries: "none",
    hostsSupported: false,
  });
  const launchpadsSection = menu.sections[0];
  assert.equal(launchpadsSection.value, "flat");
  assert.deepEqual(launchpadsSection.options, [
    { value: "flat", label: "Flat" },
    { value: "host", label: "Host", disabled: true, hint: HOSTS_UNSUPPORTED_HINT },
  ]);
  assert.equal(HOSTS_UNSUPPORTED_HINT, "Marasi needs an update");
  assert.equal(effectiveLaunchpadGroup("host", false), "flat");
  assert.equal(effectiveLaunchpadGroup("host", true), "host");
  assert.equal(effectiveLaunchpadGroup("flat", false), "flat");
});

test("toggleHostGrouping flips between host and flat", () => {
  assert.equal(toggleHostGrouping("flat"), "host");
  assert.equal(toggleHostGrouping("host"), "flat");
});

test("toggleStatusGrouping flips between status and none, and enters status from any other mode", () => {
  assert.equal(toggleStatusGrouping("none"), "status");
  assert.equal(toggleStatusGrouping("status"), "none");
  assert.equal(toggleStatusGrouping("url"), "status");
  assert.equal(toggleStatusGrouping("length"), "status");
});
