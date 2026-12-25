// The Ledger toolbar's Highlights and Marks menu counts (see
// createMatchCounts): deferred until LedgerToolbar mounts so Home startup
// avoids 20+ background count scans, and re-scheduled on project load/resync
// while the toolbar is mounted; new traffic or another client's change marks
// them stale, and recounts only a menu that is open; a switch forgets the
// last project's. Opening a menu recounts it at once, keeping the last
// numbers, dimmed.
import { get } from "svelte/store";
import { service } from "../lib/service/index.js";
import { HIGHLIGHT_TERMS } from "../lib/ledger/highlights.js";
import { MARKS } from "../lib/ledger/marks.js";
import { backgroundCountGate, createMatchCounts } from "./createMatchCounts.js";
import { followCountChanges } from "./countChanges.js";
import { ledgerStore } from "./ledgerStore";
import { homeStore } from "./homeStore.js";
import { projectData } from "./projectData.js";
import { loadSignals } from "../lib/openProgress.js";

const INTERCEPTED_TERM = "metadata.intercepted = true";
const MAX_TRAFFIC_COUNT = 100000;

const count = (query, options) => ledgerStore.countQuery(query, options);

// `metadata.intercepted = true` is an unindexed metadata scan over request
// bodies in Marasi (seconds to tens of seconds at 100k–1M pairs). When no
// content-type exclusion applies and Home's O(1) dashboard counter is
// complete, reuse it directly instead of scanning the entire request table.
const countMark = (query, options) => {
  if (query === INTERCEPTED_TERM) {
    const ledger = get(ledgerStore);
    const dashboard = get(homeStore).dashboard;
    if (ledger.exclusionLoaded && !ledger.exclusionFailed && ledger.exclusion.length === 0 && dashboard?.interceptedComplete) {
      const n = dashboard.intercepted ?? 0;
      return Promise.resolve({ count: Math.min(n, MAX_TRAFFIC_COUNT), capped: n > MAX_TRAFFIC_COUNT });
    }
  }
  return ledgerStore.countQuery(query, options);
};

/** { [highlight term]: count } for the Highlights menu. */
export const highlightCounts = createMatchCounts({
  queries: () => HIGHLIGHT_TERMS,
  count,
  gate: backgroundCountGate,
});
/** { [mark term]: count } for the Marks menu. */
export const markCounts = createMatchCounts({
  queries: () => MARKS.map((mark) => mark.term),
  count: countMark,
  gate: backgroundCountGate,
});

const all = [highlightCounts, markCounts];
let toolbarMounted = false;
/** Preloads Highlights and Marks counts once the Ledger toolbar is mounted. */
export const scheduleLedgerMenuCounts = () => all.forEach((counts) => counts.schedule());
/** Tracks whether LedgerToolbar is mounted so load/resync on /ledger still preloads counts. */
export function setLedgerToolbarMounted(mounted) {
  toolbarMounted = mounted;
  if (mounted) scheduleLedgerMenuCounts();
}

projectData.register("ledgerMenuCounts", {
  signal: loadSignals.traffic,
  clear: () => all.forEach((counts) => counts.clear()),
  load: async () => {
    if (toolbarMounted) scheduleLedgerMenuCounts();
  },
  resync: async () => {
    if (toolbarMounted) scheduleLedgerMenuCounts();
  },
});
followCountChanges(service, () => all.forEach((counts) => counts.changed()));
