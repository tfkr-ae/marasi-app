// Rows of the Launchpad file tree. Every function here is pure: whatever it
// reads is an argument, so Svelte re-renders whenever grouping, paging, open
// folders or the selection change.

import { endedWithoutStatus, hasEntryResponse } from "./format.js";
import { groupFolderId } from "./groupMenu.js";
import { mismatchedHostLabel, normalizeHost, normalizeHosts } from "./hosts.js";
import { buildUrlContextForest, collectUrlFolderIds, findUrlAncestorIds } from "./urlContext.js";

/** Entries a list shows before its "earlier entries" row. */
export const WINDOW = 10;
/** Entries one "Show more" click reveals. */
export const STEP = 50;

const byHostName = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }) || (a < b ? -1 : a > b ? 1 : 0);

// Distinct entries' hosts in `rows` that differ from `groupHost`, sorted by
// full normalized host with each entry's compact chip label.
function hiddenExtraHostsIn(rows, groupHost) {
  if (!groupHost) return [];
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const label = mismatchedHostLabel(row.entry.Host, groupHost);
    if (!label) continue;
    const host = normalizeHost(row.entry.Host);
    if (seen.has(host)) continue;
    seen.add(host);
    out.push({ host, label });
  }
  return out.sort((a, b) => byHostName(a.host, b.host));
}

// The last `shown` rows of one list, preceded by an "earlier" row. The
// window widens so the selected entry is never hidden.
function windowed(rows, list, depth, shown, label, selectedEntryId, hostGroupHost = null) {
  const selected = rows.findIndex((row) => row.entry.ID === selectedEntryId);
  const hidden = Math.max(0, Math.min(rows.length - shown, selected < 0 ? Infinity : selected));
  const last = rows.slice(hidden).map((row) => ({ ...row, depth, list, label }));
  if (!hidden) return last;
  const hiddenExtraHosts = hiddenExtraHostsIn(rows.slice(0, hidden), hostGroupHost);
  return [{ kind: "more", list, hidden, total: rows.length, depth, hiddenExtraHosts }, ...last];
}

/**
 * The launchpads the tree lists for `state.search`. A name or description
 * match lists the whole launchpad (`matchedEntries: null`). Otherwise a
 * launchpad with entries matching Marasi's search (`state.entrySearch`,
 * entry ids by launchpad id) lists just those; `matchCount` counts them even
 * before the launchpad's entries load.
 */
export function searchLaunchpads({ search, launchpads, entriesByLaunchpad, entrySearch }) {
  const query = search.trim().toLowerCase();
  const results = [];
  for (const launchpad of launchpads) {
    const entries = entriesByLaunchpad[launchpad.ID] || [];
    if (!query || `${launchpad.Name} ${launchpad.Description}`.toLowerCase().includes(query)) {
      results.push({ launchpad, entries, matchedEntries: null });
      continue;
    }
    const ids = entrySearch?.matches?.[launchpad.ID];
    if (!ids?.length) continue;
    const keep = new Set(ids);
    const matchedEntries = entries.filter((entry) => keep.has(entry.ID));
    results.push({ launchpad, entries, matchedEntries, matchCount: ids.length });
  }
  return results;
}

/**
 * Entry count and the newest entry's status from Marasi's launchpad summary;
 * 0 while that entry awaits its response, nulls when there is no summary.
 */
export function launchpadSummary(launchpad) {
  const count = launchpad?.EntryCount;
  if (typeof count !== "number") return { count: null, lastStatus: null };
  return { count, lastStatus: count ? (launchpad.LastStatusCode ?? 0) : null };
}

/** Label for the Host group holding launchpads with no primary host. */
export const NO_HOST_LABEL = "No host";

/** Distinct lowercased hosts for a launchpad, split into primary and extra hosts. */
export function launchpadHostsMeta(launchpad) {
  const allHosts = normalizeHosts(launchpad?.Hosts);
  return {
    primaryHost: allHosts[0] ?? null,
    extraHosts: allHosts.slice(1),
    allHosts,
  };
}

/** Stable Host group ID for a launchpad's primary host (or "no-host"). */
export function hostGroupId(launchpad) {
  const { primaryHost } = launchpadHostsMeta(launchpad);
  return primaryHost ? `host:${primaryHost}` : "no-host";
}

const byHostGroup = (a, b) => {
  if (a.noHost !== b.noHost) return a.noHost ? 1 : -1;
  if (a.noHost) return 0;
  return (
    a.host.localeCompare(b.host, undefined, { sensitivity: "base" }) ||
    (a.host < b.host ? -1 : a.host > b.host ? 1 : 0)
  );
};

/**
 * Groups filtered launchpad search results by primary host (`launchpad.Hosts[0]`),
 * sorted alphabetically case-insensitively with `No host` last, preserving
 * launchpad order within each group and exposing multi-host metadata on each item.
 */
export function groupLaunchpadsByHost(results) {
  const groups = new Map();
  for (const result of results || []) {
    const meta = launchpadHostsMeta(result.launchpad);
    const noHost = meta.primaryHost === null;
    const id = noHost ? "no-host" : `host:${meta.primaryHost}`;
    let group = groups.get(id);
    if (!group) {
      group = {
        id,
        host: meta.primaryHost,
        label: noHost ? NO_HOST_LABEL : meta.primaryHost,
        noHost,
        extraHostSet: new Set(),
        extraHosts: [],
        items: [],
        count: 0,
      };
      groups.set(id, group);
    }
    if (!noHost) {
      for (const extra of meta.extraHosts) group.extraHostSet.add(extra);
    }
    group.items.push({ ...result, ...meta });
    group.count += 1;
  }
  return [...groups.values()]
    .map(({ extraHostSet, ...group }) => ({
      ...group,
      extraHosts: [...extraHostSet].sort(byHostName),
    }))
    .sort(byHostGroup);
}

// Shared unanswered fallback for status and length grouping.
function unansweredKey(entry, launch, emptyLabel) {
  const status = launch === undefined ? entry.Metadata?.launch?.status : launch?.Status;
  if (status === "cancelled" || status === "failed") return status;
  return endedWithoutStatus(entry, launch) ? emptyLabel : "pending";
}

// Folders for entries without a response code, after the code folders.
const UNANSWERED = ["no status", "pending", "cancelled", "failed"];

/**
 * The status folder an entry belongs to: its response code, else how its
 * launch ended ("cancelled" or "failed"), else "no status" once it is done
 * without one, else "pending". `launch` is the
 * live outcome when known; the entry's stored `metadata.launch` otherwise.
 */
export function statusKey(entry, launch = undefined) {
  if (entry.StatusCode > 0) return String(entry.StatusCode);
  return unansweredKey(entry, launch, "no status");
}

// Code folders in numeric order, then the unanswered folders in UNANSWERED order.
const statusRank = (key) =>
  UNANSWERED.includes(key) ? 1000 + UNANSWERED.indexOf(key) : Number(key);
const byStatus = (a, b) => statusRank(a) - statusRank(b);

// Fixed byte-range tiers for Length grouping, smallest to largest, followed
// by unanswered folders so non-responses never mix into 0 B.
const LENGTH_BUCKETS = [
  [0, "0 B"],
  [255, "< 256 B"],
  [1023, "256 B – 1 KB"],
  [4095, "1 – 4 KB"],
  [16383, "4 – 16 KB"],
  [65535, "16 – 64 KB"],
  [262143, "64 – 256 KB"],
  [1048575, "256 KB – 1 MB"],
  [Infinity, "> 1 MB"],
];
const LENGTH_UNANSWERED = ["no response", "pending", "cancelled", "failed"];
const LENGTH_ORDER = [...LENGTH_BUCKETS.map(([, label]) => label), ...LENGTH_UNANSWERED];
const LENGTH_RANK = new Map(LENGTH_ORDER.map((label, index) => [label, index]));
const LENGTH_UNANSWERED_SET = new Set(LENGTH_UNANSWERED);
const byLength = (a, b) => (LENGTH_RANK.get(a) ?? Infinity) - (LENGTH_RANK.get(b) ?? Infinity);

/**
 * The length bucket an entry belongs to: fixed byte-range tiers for answered
 * entries (a positive status code, or a raw launch that replied plainly), else
 * how its launch ended ("cancelled" or "failed"), else "no response" once it
 * is done without a reply, else "pending".
 */
export function lengthKey(entry, launch = undefined) {
  if (hasEntryResponse(entry)) {
    const raw = entry.Length;
    const text = raw == null ? "" : String(raw).trim();
    const parsed = text === "" ? 0 : Number(text);
    const bytes = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    for (const [max, label] of LENGTH_BUCKETS) {
      if (bytes <= max) return label;
    }
  }
  return unansweredKey(entry, launch, "no response");
}

const FLAT_GROUP_MODES = {
  status: { keyOf: statusKey, compare: byStatus, isMuted: (key) => UNANSWERED.includes(key) },
  length: { keyOf: lengthKey, compare: byLength, isMuted: (key) => LENGTH_UNANSWERED_SET.has(key) },
};

/**
 * Every entry-group folder ID present in `entries` for `groupEntries`.
 * Returns an empty array when `groupEntries` is `"none"` or has no folders.
 */
export function entryGroupFolderIds(launchpadId, entries, { groupEntries = "none", launchFor } = {}) {
  const flat = FLAT_GROUP_MODES[groupEntries];
  if (flat) {
    const ids = new Set();
    for (const entry of entries) {
      ids.add(groupFolderId(launchpadId, groupEntries, flat.keyOf(entry, launchFor?.(entry))));
    }
    return [...ids];
  }
  if (groupEntries === "url") {
    const indexed = entries.map((entry, index) => ({ kind: "entry", entry, index }));
    return collectUrlFolderIds(buildUrlContextForest(launchpadId, indexed));
  }
  return [];
}

/**
 * Ancestor folder IDs leading to `entryId` inside `launchpadId` under
 * `groupEntries`, outermost first. Empty when not grouped or not found.
 */
export function entryAncestorFolderIds(launchpadId, entries, entryId, { groupEntries = "none", launchFor } = {}) {
  const flat = FLAT_GROUP_MODES[groupEntries];
  if (flat) {
    const entry = entries.find((item) => item.ID === entryId);
    if (!entry) return [];
    return [groupFolderId(launchpadId, groupEntries, flat.keyOf(entry, launchFor?.(entry)))];
  }
  if (groupEntries === "url") {
    const indexed = entries.map((entry, index) => ({ kind: "entry", entry, index }));
    return findUrlAncestorIds(buildUrlContextForest(launchpadId, indexed), entryId);
  }
  return [];
}

/**
 * The rows under one open launchpad: its Launchpad entries in entry order,
 * each numbered by it (`index`, from 0), windowed to the last `WINDOW` (plus
 * whatever `shownByList[list]` adds, and widened to keep `selectedEntryId`
 * in view).
 * With `groupEntries` set (such as `"status"` or `"length"`), they are filed
 * into mode-specific folders, each windowed the same way. A folder is open
 * when `openGroups` says so, else when it holds `selectedEntryId`.
 */
export function entryRows(options) {
  return markLast(buildRows(options));
}

// Flags the final entry row of each list; the End-of button scrolls to it.
function markLast(rows) {
  const seen = new Set();
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const { kind, list } = rows[i];
    if (kind !== "entry" || !list || seen.has(list)) continue;
    seen.add(list);
    rows[i] = { ...rows[i], last: true };
  }
  return rows;
}

function buildRows({
  launchpad,
  entries,
  matchedEntries = null,
  groupEntries = "none",
  shownByList = {},
  openGroups = {},
  selectedEntryId = null,
  launchFor = undefined,
  hostGroupHost = null,
}) {
  const indexed = entries.map((entry, index) => ({ kind: "entry", entry, index }));
  if (matchedEntries) {
    const keep = new Set(matchedEntries.map((entry) => entry.ID));
    return indexed.filter((row) => keep.has(row.entry.ID)).map((row) => ({ ...row, depth: 1 }));
  }
  const shown = (list) => shownByList[list] ?? WINDOW;
  const flat = FLAT_GROUP_MODES[groupEntries];
  if (flat) {
    const groups = new Map();
    for (const row of indexed) {
      const key = flat.keyOf(row.entry, launchFor?.(row.entry));
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const rows = [];
    for (const key of [...groups.keys()].sort(flat.compare)) {
      const groupRows = groups.get(key);
      const id = groupFolderId(launchpad.ID, groupEntries, key);
      const open = openGroups[id] ?? groupRows.some((row) => row.entry.ID === selectedEntryId);
      rows.push({
        kind: "group",
        mode: groupEntries,
        id,
        key,
        label: key,
        count: groupRows.length,
        open,
        depth: 1,
        ...(flat.isMuted(key) ? { muted: true } : {}),
      });
      if (open) {
        rows.push(...windowed(groupRows, id, 2, shown(id), `${launchpad.Name} · ${key}`, selectedEntryId, hostGroupHost));
      }
    }
    return rows;
  }

  if (groupEntries === "url") {
    const forest = buildUrlContextForest(launchpad.ID, indexed);
    const singleFolder = forest.length === 1 && forest[0].children.length === 0;
    const selectedAncestors = selectedEntryId ? new Set(findUrlAncestorIds(forest, selectedEntryId)) : null;
    const rows = [];
    const emit = (nodes, depth) => {
      for (const node of nodes) {
        const defaultOpen = (singleFolder && depth === 1) || Boolean(selectedAncestors?.has(node.id));
        const open = openGroups[node.id] ?? defaultOpen;
        rows.push({
          kind: "group",
          mode: "url",
          id: node.id,
          key: node.key,
          label: node.label,
          count: node.count,
          open,
          depth,
          ...(node.isNoPath ? { muted: true } : {}),
        });
        if (!open) continue;
        if (node.directEntries.length) {
          rows.push(
            ...windowed(
              node.directEntries,
              node.id,
              depth + 1,
              shown(node.id),
              `${launchpad.Name} · ${node.key}`,
              selectedEntryId,
            ),
          );
        }
        if (node.children.length) emit(node.children, depth + 1);
      }
    };
    emit(forest, 1);
    return rows;
  }

  return windowed(indexed, launchpad.ID, 1, shown(launchpad.ID), launchpad.Name, selectedEntryId, hostGroupHost);
}
