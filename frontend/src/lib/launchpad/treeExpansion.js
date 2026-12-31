// Which host groups, launchpads and entry-group folders the tree shows open.
// Pure: the tree keeps `expanded` (launchpad ID → bool), `openGroups` (folder
// ID → bool, as read by treeRows.entryRows) and `openHostGroups` (host group
// ID → bool) and swaps in what these return.
import { entryAncestorFolderIds, entryGroupFolderIds, hostGroupId } from "./treeRows.js";

// IDs of every entry-group folder across `launchpads` for `groupEntries`.
const activeFolderIds = (launchpads, entriesByLaunchpad, groupEntries, launchFor) =>
  launchpads.flatMap(({ ID }) =>
    entryGroupFolderIds(ID, entriesByLaunchpad[ID] || [], { groupEntries, launchFor }),
  );

// Distinct Host group IDs across `launchpads` when host grouping is active.
const activeHostGroupIds = (launchpads, groupLaunchpads) =>
  groupLaunchpads === "host" ? [...new Set((launchpads || []).map(hostGroupId))] : [];

const allSet = (ids, value) => Object.fromEntries(ids.map((id) => [id, value]));

/**
 * Whether Host group `groupId` renders open: defaults to true unless
 * explicitly collapsed, and always auto-expands while searching.
 */
export function isHostGroupOpen(openHostGroups = {}, groupId, { searching = false } = {}) {
  return searching || (openHostGroups[groupId] ?? true);
}

/**
 * Every launchpad open, plus every entry-group folder for the active
 * `groupEntries` mode and every Host group when `groupLaunchpads === "host"`.
 */
export function expandAll({
  launchpads,
  entriesByLaunchpad,
  groupLaunchpads = "flat",
  groupEntries = "none",
  openGroups = {},
  openHostGroups = {},
  launchFor,
}) {
  const ids = activeFolderIds(launchpads, entriesByLaunchpad, groupEntries, launchFor);
  const hostIds = activeHostGroupIds(launchpads, groupLaunchpads);
  return {
    expanded: allSet(launchpads.map((launchpad) => launchpad.ID), true),
    openGroups: ids.length ? { ...openGroups, ...allSet(ids, true) } : openGroups,
    openHostGroups: hostIds.length
      ? { ...openHostGroups, ...allSet([...Object.keys(openHostGroups), ...hostIds], true) }
      : openHostGroups,
  };
}

/**
 * Every host group, launchpad and active entry-group folder closed. Explicit
 * `false`s, so neither autoExpand nor a folder holding the selected entry
 * reopens them.
 */
export function collapseAll({
  launchpads,
  entriesByLaunchpad,
  groupLaunchpads = "flat",
  groupEntries = "none",
  openGroups = {},
  openHostGroups = {},
  launchFor,
}) {
  const ids = [
    ...Object.keys(openGroups),
    ...activeFolderIds(launchpads, entriesByLaunchpad, groupEntries, launchFor),
  ];
  const hostIds = [
    ...Object.keys(openHostGroups),
    ...activeHostGroupIds(launchpads, groupLaunchpads),
  ];
  return {
    expanded: allSet(launchpads.map((launchpad) => launchpad.ID), false),
    openGroups: allSet(ids, false),
    openHostGroups: allSet(hostIds, false),
  };
}

/**
 * Opens the enclosing Host group (when host-grouped) and `launchpadId` itself,
 * overriding a collapse, so the launchpad's row renders.
 */
export function revealLaunchpad(
  {
    expanded,
    openGroups = {},
    openHostGroups = {},
    launchpads = [],
    groupLaunchpads = "flat",
  },
  launchpadId,
) {
  let nextHostGroups = openHostGroups;
  if (groupLaunchpads === "host") {
    const launchpad = launchpads.find((item) => item.ID === launchpadId);
    if (launchpad) {
      nextHostGroups = { ...openHostGroups, [hostGroupId(launchpad)]: true };
    }
  }
  return {
    expanded: { ...expanded, [launchpadId]: true },
    openGroups,
    openHostGroups: nextHostGroups,
  };
}

/**
 * Opens the enclosing Host group (when host-grouped), launchpad holding
 * `entryId`, and its ancestor entry-group folders for the active
 * `groupEntries` mode, overriding a collapse, so the entry's row renders.
 * When `entryId` is null or undefined, reveals the launchpad itself.
 */
export function revealEntry(state, launchpadId, entryId) {
  const base = revealLaunchpad(state, launchpadId);
  if (!entryId) return base;
  const { openGroups = {}, entriesByLaunchpad, groupEntries = "none", launchFor } = state;
  const entries = entriesByLaunchpad[launchpadId] || [];
  const ancestors = entryAncestorFolderIds(launchpadId, entries, entryId, { groupEntries, launchFor });
  return {
    ...base,
    openGroups: ancestors.length ? { ...openGroups, ...allSet(ancestors, true) } : openGroups,
  };
}

/**
 * Opens `selectedId` the first time it is selected; once the user (or
 * collapseAll) has chosen open or closed, that choice stands.
 */
export function autoExpand(expanded, selectedId) {
  if (!selectedId || expanded[selectedId] !== undefined) return expanded;
  return { ...expanded, [selectedId]: true };
}
