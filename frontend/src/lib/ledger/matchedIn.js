// Where a query result matched (Marasi's matched_in, page-scoped), as the
// Ledger shows it: seven lanes, one per source group, drawn on each row
// (MatchedLanes.svelte) and counted above the table (MatchedFacets.svelte),
// where picking lanes marks the rows that matched in them. Plain module.

/** The source groups, in lane order, each with a colour that reads in both themes. */
export const LANES = Object.freeze([
  { key: "request", label: "Request", color: "#6c9bd2", sources: ["request_head", "request_body"] },
  { key: "response", label: "Response", color: "#85be4d", sources: ["response_head", "response_body"] },
  { key: "note", label: "Note", color: "#d9a441", sources: ["note"] },
  { key: "metadata", label: "Metadata", color: "#cf6fb0", sources: ["metadata"] },
  { key: "finding", label: "Finding", color: "#e0605a", sources: ["finding"] },
  { key: "test_case", label: "Test case", color: "#a084dc", sources: ["test_case"] },
  { key: "messages", label: "Messages", color: "#3fb0ac", sources: ["websocket_message", "stream_message"] },
]);

/** Each lane's sources, as GET /traffic/count's matched_in groups take them. */
export const LANE_GROUPS = Object.freeze(LANES.map((lane) => lane.sources));

/**
 * The facets' counts: Marasi's per-lane counts over the whole results when
 * it sent them (`whole`, [{ Count, Capped }] in LANES order, from
 * GET /traffic/count), else the loaded rows' (`exact` false: "first N").
 */
export function facetCounts(rows, whole) {
  if (Array.isArray(whole) && whole.length === LANES.length) {
    return { counts: whole.map((g) => g.Count), capped: whole.map((g) => g.Capped), exact: true };
  }
  const { counts, matched } = laneCounts(rows);
  return { counts, capped: counts.map(() => false), exact: false, matched };
}

/** True when the row carries matched_in: a query result whose text terms matched. */
export const hasMatches = (row) => Boolean(row?.MatchedIn?.length);

/** Which lanes a row matched in, as booleans in LANES order. */
export function lanesOf(row) {
  const have = new Set(row?.MatchedIn ?? []);
  return LANES.map((lane) => lane.sources.some((source) => have.has(source)));
}

/** How many of `rows` matched in each lane, and how many carry matched_in at all. */
export function laneCounts(rows) {
  const counts = LANES.map(() => 0);
  let matched = 0;
  for (const row of rows ?? []) {
    if (!hasMatches(row)) continue;
    matched++;
    lanesOf(row).forEach((on, i) => {
      if (on) counts[i]++;
    });
  }
  return { counts, matched };
}

/**
 * The lane a row is marked with while lanes are picked (indexes into
 * LANES): the first picked lane it matched in, -1 when it matched in none
 * (the row dims), or null when nothing is picked.
 */
export function pickedLane(row, picked) {
  if (!picked?.size) return null;
  const lanes = lanesOf(row);
  return [...picked].sort((a, b) => a - b).find((i) => lanes[i]) ?? -1;
}

/** `picked` with lane `i` turned over. */
export function togglePicked(picked, i) {
  const next = new Set(picked);
  if (next.has(i)) next.delete(i);
  else next.add(i);
  return next;
}
