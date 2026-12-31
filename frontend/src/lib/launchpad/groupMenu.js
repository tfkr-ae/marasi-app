// Model for the Launchpad dock's Group popover menu. Pure so both
// LaunchpadTree.svelte and tests read the same sections, labels and active state.

export const HOSTS_UNSUPPORTED_HINT = "Marasi needs an update";

/** Stable folder ID for an entry group inside `launchpadId` under `mode`. */
export const groupFolderId = (launchpadId, mode, key) => `${launchpadId}:${mode}:${key}`;

export const LAUNCHPAD_GROUP_OPTIONS = Object.freeze([
  { value: "flat", label: "Flat" },
  { value: "host", label: "Host" },
]);

export const ENTRY_GROUP_OPTIONS = Object.freeze([
  { value: "none", label: "Entry order" },
  { value: "status", label: "Status" },
  { value: "url", label: "URL context" },
  { value: "length", label: "Length" },
]);

/** Effective launchpad grouping: falls back to "flat" on an older Marasi without host summaries. */
export function effectiveLaunchpadGroup(groupLaunchpads = "flat", hostsSupported = true) {
  if (groupLaunchpads === "host" && !hostsSupported) return "flat";
  return groupLaunchpads;
}

/** Whether either grouping axis is active (not Flat + Entry order). */
export function isGroupingActive({ groupLaunchpads = "flat", groupEntries = "none" } = {}) {
  return groupLaunchpads !== "flat" || groupEntries !== "none";
}

/** Toggles Host launchpad grouping on or off. */
export function toggleHostGrouping(groupLaunchpads) {
  return groupLaunchpads === "host" ? "flat" : "host";
}

/** Toggles Status entry grouping on or off (⌘⇧G). */
export function toggleStatusGrouping(groupEntries) {
  return groupEntries === "status" ? "none" : "status";
}

/**
 * Builds the DockHeader `menu` descriptor for the Launchpad Group popover:
 * two labelled radio sections (Launchpads and Entries).
 */
export function groupMenuModel({
  groupLaunchpads = "flat",
  groupEntries = "none",
  hostsSupported = true,
  onLaunchpadsChange = () => {},
  onEntriesChange = () => {},
}) {
  return {
    ariaLabel: "Group launchpads and entries",
    sections: [
      {
        id: "launchpads",
        label: "Launchpads",
        value: effectiveLaunchpadGroup(groupLaunchpads, hostsSupported),
        onChange: onLaunchpadsChange,
        options: LAUNCHPAD_GROUP_OPTIONS.map((option) =>
          option.value === "host" && !hostsSupported
            ? { ...option, disabled: true, hint: HOSTS_UNSUPPORTED_HINT }
            : option,
        ),
      },
      {
        id: "entries",
        label: "Entries",
        value: groupEntries,
        onChange: onEntriesChange,
        options: ENTRY_GROUP_OPTIONS,
      },
    ],
  };
}
