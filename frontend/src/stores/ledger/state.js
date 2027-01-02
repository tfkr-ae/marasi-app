// The Ledger store's state: its shape, the pure helpers over rows and the window, and the selection's invariants.
import { LEDGER_DOCK } from "../../lib/dock/dock.js";
import { sameID } from "../../lib/ledger/pairs.js";
import { DEFAULT_SORT } from "../../lib/ledger/table.js";

/** The drawer's share of the table area's height: default and limits. */
export const DRAWER_SPLIT = { default: 0.42, min: 0.15, max: 0.85 };

/** The default sort: newest first. */
export { DEFAULT_SORT };

export function emptyResults() {
  return {
    // Changes each time fresh results load from the top, so the table can
    // scroll there; a refresh in place keeps it.
    reset: 0,
    // The loaded pages, top to bottom: { items, first, last }, where
    // `first` and `last` are the cursors at the page's first and last rows,
    // or null when unknown (a page read from the top) or at the end.
    chunks: [],
    // Whether rows exist above or below the window.
    hasBefore: false,
    hasAfter: false,
    // The window's first row's position in the results, or null when
    // unknown (after a refresh in place, until the top is loaded again).
    start: 0,
    // The as_of every page of these results passes; null before the first
    // page, or when the project had no pairs.
    asOf: null,
    // The newest pair the table shows: `asOf`, or the newest live pair that
    // joined the top of the newest-first live view since. Counts, new
    // matches and ⌘A go by it; pages still pass `asOf`.
    shownAsOf: null,
    // True until the first page arrives.
    loading: true,
    // True when reading a page failed; pages stop loading until a reload.
    failed: false,
    indexComplete: true,
    // { count, capped } once counted; null until then.
    count: null,
    // The query these rows answer, or null before the first page. ⌘A goes by
    // it, as `query.ranQuery` empties before the live view's rows arrive.
    query: null,
    // What these rows left out, as their page says: { types, sources }, or
    // null before the first page. Everything about the results (counts, later
    // pages, live pairs, ⌘A, the sitemap) goes by it, never by the project's
    // setting, which can change or fail to load after the rows were read.
    excluded: null,
    // How many pairs that hides from the results, new ones included; null
    // when unknown.
    hidden: null,
    // Matches captured after `as_of` that the table doesn't show.
    newCount: 0,
    newCapped: false,
  };
}

export function emptyQueryState() {
  return {
    // The last query that ran successfully; "" in the live view.
    ranQuery: "",
    // The last failed query: { query, message, position }, where position is
    // marasi's 1-based character offset into `query`, or null when the failure
    // wasn't in the query text. null when the last query that ran was valid.
    error: null,
  };
}

// The table and drawer layout. It outlasts a project switch.
export function initialLayout() {
  return {
    // The sitemap dock: its width in px, and whether it is collapsed to a strip.
    dock: { width: LEDGER_DOCK.default, collapsed: false },
    // The drawer's share of the table area's height, whether it covers the
    // table, and whether its left details column or right actions column is
    // expanded from its rail.
    drawer: {
      split: DRAWER_SPLIT.default,
      maximised: false,
      leftExpanded: false,
      rightExpanded: false,
    },
  };
}

export function emptySelection() {
  return {
    // The selected pairs' IDs, as strings. Replaced, never mutated, so a
    // subscriber can tell a change by identity.
    ids: new Set(),
    // Where ⇧-click and ⇧↑/↓ ranges start: the last row clicked without ⇧.
    anchor: null,
    // The pair the drawer shows, or null when nothing is selected. Always
    // one of `ids`.
    focus: null,
    // The focused pair's response when it arrived after the pair was
    // selected, so the drawer can show it without reloading.
    incomingResponse: null,
    // After ⌘A, the whole query instead of listed pairs: { text, exclusion,
    // sources, asOf, count }, where `count` is { count, capped } once counted. `ids`
    // then holds the loaded rows it covers. null otherwise.
    query: null,
  };
}

export function initialState(layout = initialLayout(), sort = DEFAULT_SORT) {
  return {
    layout,
    selection: emptySelection(),
    // The focused pair's row, kept while its page is out of the window.
    focusRow: null,
    // The project's setting, which the Hidden menu edits (what the rows left
    // out is `results.excluded`). Content types: exact types and major/*
    // values.
    exclusion: [],
    // Sources (lib/ledger/sources.js); [] when Marasi can't hide any.
    sourceExclusion: [],
    // True once the project's exclusions have loaded (or failed to).
    exclusionLoaded: false,
    // True when reading the project's exclusion failed, so callers don't
    // treat the fallback `[]` as the stored list and overwrite it.
    exclusionFailed: false,
    // True when the project keeps its own exclusion, false when it follows
    // the app default, null until known.
    ownExclusion: null,
    // The same for the hidden sources, which are read and saved apart.
    sourcesFailed: false,
    ownSources: null,
    // False on a Marasi that can't hide sources, null until known.
    sourcesSupported: null,
    // Sources this Marasi supports excluding, null until known.
    supportedSources: null,
    // The app default exclusion, once loaded for Settings.
    defaultExclusion: null,
    // The sources hidden by default, the same.
    defaultSources: null,
    // The Hidden menu's pair counts, loaded when the menu opens: per content
    // type (CountContentTypes' Counts), without the hidden sources' pairs,
    // and per source, { [id]: count }. `complete` is the sitemap job's.
    typeCounts: { counts: [], sources: {}, complete: true, loaded: false },
    // The table's sort; it outlasts a project switch.
    sort,
    // The text in the query box.
    queryText: "",
    // True while the query box's delay timer is waiting to run a query.
    queryPending: false,
    // True while Marasi reads fresh results from the top (a query, a sort,
    // the live view again); the table shows ghost rows meanwhile.
    querying: false,
    query: emptyQueryState(),
    results: emptyResults(),
  };
}

// tableRows' last result, so the same chunks give the same array and a
// subscriber can tell an unchanged table by identity. Also caches O(1)
// lookup maps (by ID and by Number) and chunk metadata (maxNumber,
// hasMatches) so navigation, selection, live flushes and table layout avoid
// repeated O(N) scans across the window.
let tableRowsCache = {
  chunks: null,
  rows: [],
  byID: new Map(),
  indexByID: new Map(),
  byNumber: new Map(),
  maxNumber: 0,
  hasMatches: false,
};

function ensureTableRowsCache(chunks) {
  if (tableRowsCache.chunks === chunks) return tableRowsCache;
  const rows = chunks.flatMap((chunk) => chunk.items);
  const byID = new Map();
  const indexByID = new Map();
  const byNumber = new Map();
  let maxNumber = 0;
  let hasMatches = false;
  rows.forEach((row, pos) => {
    const id = String(row.ID);
    byID.set(id, row);
    indexByID.set(id, pos);
    if (row.Number) {
      byNumber.set(row.Number, row);
      if (row.Number > maxNumber) maxNumber = row.Number;
    }
    if (!hasMatches && row.MatchedIn?.length > 0) hasMatches = true;
  });
  tableRowsCache = { chunks, rows, byID, indexByID, byNumber, maxNumber, hasMatches };
  return tableRowsCache;
}

/** The rows the Ledger table holds, top to bottom: the loaded window. */
export function tableRows(state) {
  return ensureTableRowsCache(state.results.chunks).rows;
}

/** O(1) lookup of a loaded row by ID. */
export function findRowByID(state, id) {
  if (id == null) return undefined;
  return ensureTableRowsCache(state.results.chunks).byID.get(String(id));
}

/** O(1) lookup of a loaded row's window index by ID, or -1. */
export function rowIndexByID(state, id) {
  if (id == null) return -1;
  return ensureTableRowsCache(state.results.chunks).indexByID.get(String(id)) ?? -1;
}

/** O(1) Map of string ID -> window index for the current window. */
export function tableRowIndexMap(state) {
  return ensureTableRowsCache(state.results.chunks).indexByID;
}

/** O(1) lookup of a loaded row by its pair number. */
export function findRowByNumber(state, number) {
  return ensureTableRowsCache(state.results.chunks).byNumber.get(number);
}

/** Cached aggregate metadata over the loaded window: `{ maxNumber, hasMatches }`. */
export function tableRowsMeta(state) {
  const cached = ensureTableRowsCache(state.results.chunks);
  return { maxNumber: cached.maxNumber, hasMatches: cached.hasMatches };
}

// The IDs of the rows from `a` to `b` in table order, both included; just
// [b] when either has left the table.
export function rowRange(rows, a, b, indexMap = null) {
  const i = indexMap ? (indexMap.get(String(a)) ?? -1) : rows.findIndex((row) => sameID(row.ID, a));
  const j = indexMap ? (indexMap.get(String(b)) ?? -1) : rows.findIndex((row) => sameID(row.ID, b));
  if (i < 0 || j < 0) return [String(b)];
  return rows.slice(Math.min(i, j), Math.max(i, j) + 1).map((row) => String(row.ID));
}

/** `split` within the drawer's limits. */
export function clampDrawerSplit(split) {
  return Math.min(DRAWER_SPLIT.max, Math.max(DRAWER_SPLIT.min, split));
}

// Applies `fn` to every row of `chunks`; returns `chunks` itself when `fn`
// replaced none.
export function mapChunks(chunks, fn) {
  let changed = false;
  const mapped = chunks.map((chunk) => {
    let chunkChanged = false;
    const items = [];
    for (const item of chunk.items) {
      const next = fn(item);
      if (next !== item) chunkChanged = true;
      if (next) items.push(next);
    }
    if (!chunkChanged) return chunk;
    changed = true;
    return { ...chunk, items };
  });
  return changed ? mapped : chunks;
}

// The chunk holding row `index` of the window, and the row's offset in it.
export function locate(chunks, index) {
  let start = 0;
  for (let c = 0; c < chunks.length; c++) {
    const length = chunks[c].items.length;
    if (index < start + length) return { c, k: index - start, start };
    start += length;
  }
  return null;
}

/** Whether two exclusion lists hold the same values in the same order. */
export function sameList(a, b) {
  return a === b || (a.length === b.length && a.every((value, i) => value === b[i]));
}

/** Whether two of results' `excluded` leave out the same pairs. */
export function sameExcluded(a, b) {
  return a === b || (a != null && b != null && sameList(a.types, b.types) && sameList(a.sources, b.sources));
}

// The selection only holds pairs the results list: when a query, an
// exclusion or a project switch removes some, they leave the selection.
// When the focused pair leaves, the focus moves to the last one left, and
// with none left the drawer closes.
export function prunedSelection(state) {
  const selection = state.selection;
  // A ⌘A selection lasts while the query and exclusions it was made under do.
  if (selection.query) {
    const { text, exclusion, sources } = selection.query;
    const same = text === state.results.query && sameExcluded({ types: exclusion, sources }, state.results.excluded);
    return same ? selection : emptySelection();
  }
  if (selection.ids.size === 0) return selection;
  const shown = tableRowIndexMap(state);
  const ids = new Set([...selection.ids].filter((id) => shown.has(id)));
  if (ids.size === selection.ids.size) return selection;
  if (ids.size === 0) return emptySelection();
  const focus = ids.has(selection.focus) ? selection.focus : [...ids].at(-1);
  return {
    ids,
    anchor: ids.has(selection.anchor) ? selection.anchor : focus,
    focus,
    incomingResponse: focus === selection.focus ? selection.incomingResponse : null,
    query: null,
  };
}

// The ⌘A selection with `ids` set to the loaded rows up to its as_of, or
// the same selection when they haven't changed. Pair IDs sort by capture
// time.
export function withQueryRows(state) {
  const selection = state.selection;
  const ids = coveredRows(state, selection.query.asOf);
  if (ids.length === selection.ids.size && ids.every((id) => selection.ids.has(id))) return selection;
  return { ...selection, ids: new Set(ids) };
}

// The IDs of the loaded rows captured up to `asOf`.
export function coveredRows(state, asOf) {
  const ids = [];
  for (const row of tableRows(state)) if (String(row.ID) <= asOf) ids.push(String(row.ID));
  return ids;
}
