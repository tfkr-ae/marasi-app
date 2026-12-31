// Which launchpads and entry-group folders the tree shows open. Pure: the tree
// keeps `expanded` (launchpad ID → bool) and `openGroups` (folder ID →
// bool, as read by treeRows.entryRows) and swaps in what these return.
import { entryAncestorFolderIds, entryGroupFolderIds } from "./treeRows.js";

// IDs of every entry-group folder across `launchpads` for `groupEntries`.
const activeFolderIds = (launchpads, entriesByLaunchpad, groupEntries, launchFor) =>
  launchpads.flatMap(({ ID }) =>
    entryGroupFolderIds(ID, entriesByLaunchpad[ID] || [], { groupEntries, launchFor }),
  );

const allSet = (ids, value) => Object.fromEntries(ids.map((id) => [id, value]));

/**
 * Every launchpad open, plus every entry-group folder for the active
 * `groupEntries` mode; in `"none"` mode `openGroups` is kept as is.
 */
export function expandAll({ launchpads, entriesByLaunchpad, groupEntries = "none", openGroups = {}, launchFor }) {
  const ids = activeFolderIds(launchpads, entriesByLaunchpad, groupEntries, launchFor);
  return {
    expanded: allSet(launchpads.map((launchpad) => launchpad.ID), true),
    openGroups: ids.length ? { ...openGroups, ...allSet(ids, true) } : openGroups,
  };
}

/**
 * Every launchpad and active entry-group folder closed. Explicit `false`s, so
 * neither autoExpand nor a folder holding the selected entry reopens them.
 */
export function collapseAll({ launchpads, entriesByLaunchpad, groupEntries = "none", openGroups = {}, launchFor }) {
  const ids = [
    ...Object.keys(openGroups),
    ...activeFolderIds(launchpads, entriesByLaunchpad, groupEntries, launchFor),
  ];
  return {
    expanded: allSet(launchpads.map((launchpad) => launchpad.ID), false),
    openGroups: allSet(ids, false),
  };
}

/**
 * Opens the launchpad holding `entryId`, and its ancestor entry-group folders
 * for the active `groupEntries` mode, overriding a collapse, so the entry's
 * row renders.
 */
export function revealEntry(
  { expanded, openGroups = {}, entriesByLaunchpad, groupEntries = "none", launchFor },
  launchpadId,
  entryId,
) {
  const entries = entriesByLaunchpad[launchpadId] || [];
  const ancestors = entryAncestorFolderIds(launchpadId, entries, entryId, { groupEntries, launchFor });
  return {
    expanded: { ...expanded, [launchpadId]: true },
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
