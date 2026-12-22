// Where a query result matched (Marasi's matched_in, page-scoped), as the
// Ledger shows it: seven lanes, one per source group, drawn on each row
// (MatchedLanes.svelte) and counted above the table (MatchedFacets.svelte),
// where picking lanes marks the rows that matched in them. The drawer marks
// the query's terms where the pair matched (matchTerms in
// ledgerQueryFields.js): in its editors (matchedHighlight.js) and on its
// linked findings and test cases. Plain module.
import { SLICE } from "../editorText.js";
import { nextTask } from "../nextTask.js";
import { matchTerms } from "../ledgerQueryFields.js";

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

/** The lane with `key`. */
export const laneOf = (key) => LANES.find((lane) => lane.key === key);

/** Whether the row matched in the lane with `key`. */
export function matchedLane(row, key) {
  const lane = laneOf(key);
  const have = new Set(row?.MatchedIn ?? []);
  return Boolean(lane?.sources.some((source) => have.has(source)));
}

// The fields whose terms each lane's text answers to: its sources, and for
// test cases their tags too.
const LANE_FIELDS = { test_case: ["test_case", "test_case.tags"] };

/** The query's terms for each lane, by lane key (matchTerms). */
export function laneTerms(query) {
  return Object.fromEntries(LANES.map((lane) => [lane.key, matchTerms(query, LANE_FIELDS[lane.key] ?? lane.sources)]));
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const regexOf = (term) => (term.text != null ? new RegExp(escapeRegex(term.text), "gi") : new RegExp(term.regex, `${term.flags ?? ""}g`));
// How many matches of one term are looked at for `limit` marks.
const LOOKED_AT = 4;

// Adds the matches of `re` in `text`, which starts at `offset`, to `ranges`. False once there are enough.
function collect(ranges, re, text, offset, limit) {
  for (const match of text.matchAll(re)) {
    if (!match[0].length) continue;
    ranges.push({ from: offset + match.index, to: offset + match.index + match[0].length });
    if (ranges.length >= limit * LOOKED_AT) return false;
  }
  return true;
}

/**
 * Where `terms` match in `text`, as { from, to } sorted by position, at
 * most `limit` of them; empty matches are skipped. Text terms ignore case.
 */
export function findMatches(text, terms, limit = 1000) {
  const ranges = [];
  for (const term of terms ?? []) collect(ranges, regexOf(term), String(text ?? ""), 0, limit);
  return merged(ranges, limit);
}

/**
 * `findMatches` in a CodeMirror document, a slice at a time with the UI thread
 * free between slices. A regular expression may match across any two lines,
 * so it reads the whole text in one go, after that is put together in slices.
 * Rejects with the signal's reason once `signal` aborts.
 */
export async function findMatchesInSlices(doc, terms, limit = 1000, { size = SLICE, signal } = {}) {
  const ranges = [];
  const turn = async () => {
    await nextTask();
    signal?.throwIfAborted();
  };
  for (const term of terms) {
    if (term.text == null) continue;
    const re = regexOf(term);
    for (let from = 0; from < doc.length; ) {
      await turn();
      // Every match that starts in this slice is whole in it.
      const to = from + size;
      const enough = !collect(ranges, re, doc.sliceString(from, to + term.text.length - 1), from, limit);
      if (enough) break;
      // The next match starts after the last one, as in the whole text.
      from = Math.max(to, ranges.at(-1)?.from >= from ? ranges.at(-1).to : 0);
    }
  }
  const regexes = terms.filter((term) => term.text == null);
  if (regexes.length) {
    const parts = [];
    for (let from = 0; from < doc.length; from += size) {
      await turn();
      parts.push(doc.sliceString(from, from + size));
    }
    await turn();
    const text = parts.join("");
    for (const term of regexes) {
      await turn();
      collect(ranges, regexOf(term), text, 0, limit);
    }
  }
  return merged(ranges, limit);
}

// `ranges` in order, at most `limit`, with those that overlap made one.
function merged(ranges, limit) {
  ranges.sort((a, b) => a.from - b.from || b.to - a.to);
  const out = [];
  for (const range of ranges) {
    const last = out[out.length - 1];
    if (last && range.from < last.to) last.to = Math.max(last.to, range.to);
    else out.push({ ...range });
    if (out.length > limit) break;
  }
  return out.slice(0, limit);
}

const SNIPPET_BEFORE = 24;
const SNIPPET_AFTER = 48;

/**
 * The first match of `terms` in `text` with some text either side, on one
 * line: { before, match, after }, or null when nothing matches.
 */
export function snippetOf(text, terms) {
  const flat = String(text ?? "").replace(/\s+/g, " ");
  const [first] = findMatches(flat, terms, 1);
  if (!first) return null;
  const start = Math.max(0, first.from - SNIPPET_BEFORE);
  const end = Math.min(flat.length, first.to + SNIPPET_AFTER);
  return {
    before: (start > 0 ? "…" : "") + flat.slice(start, first.from).trimStart(),
    match: flat.slice(first.from, first.to),
    after: flat.slice(first.to, end).trimEnd() + (end < flat.length ? "…" : ""),
  };
}

// The text Marasi searches on a linked finding or test case, in the order
// the drawer looks for a match, with each part's label.
const LINKED_FIELDS = {
  finding: [
    ["Title", (f) => f.Title],
    ["Writeup", (f) => f.WriteUp],
    ["Treatment plan", (f) => f.TreatmentPlan],
    ["CVSS vector", (f) => f.CVSSVector],
  ],
  test_case: [
    ["Title", (t) => t.Title],
    ["Description", (t) => t.Description],
    ["Category", (t) => t.Category],
    ["Tags", (t) => (t.Tags ?? []).join(", ")],
    ["Note", (t) => t.Note],
  ],
};

/**
 * Why a linked finding or test case (`kind` "finding" or "test_case")
 * matched: the first of its parts that `terms` match, as { label, before,
 * match, after }, or null.
 */
export function linkedMatch(kind, record, terms) {
  if (!terms?.length || !record) return null;
  for (const [label, read] of LINKED_FIELDS[kind] ?? []) {
    const snippet = snippetOf(read(record), terms);
    if (snippet) return { label, ...snippet };
  }
  return null;
}
