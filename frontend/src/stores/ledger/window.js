// The results window: reading pages of the live view or a query by cursor, trimming the window, counting the results and new matches.
import { isAborted } from "../../lib/service/errors.js";
import { LANE_GROUPS } from "../../lib/ledger/matchedIn.js";
import { emptyResults, locate, sameExcluded, tableRowIndexMap, tableRows } from "./state.js";
import { newMatchesKind } from "./selectors.js";

// New matches and hidden pairs are counted on a debounce: each traffic event
// restarts a NEW_MATCHES_DELAY_MS wait, so a burst is counted once it pauses.
// Under steady traffic that never pauses, the count still runs once
// NEW_MATCHES_MAX_WAIT_MS has passed since the first uncounted event.

/** How long traffic must pause before new matches are counted. */
export const NEW_MATCHES_DELAY_MS = 500;

/** The longest new matches wait to be counted under steady traffic. */
export const NEW_MATCHES_MAX_WAIT_MS = 3000;

// Results that couldn't be read are read again after RETRY_MS, then after
// twice as long each time, up to RETRY_MAX_MS.
const RETRY_MS = 1000;

/** The longest wait before results that couldn't be read are read again. */
export const RETRY_MAX_MS = 10000;

/**
 * `run` on that debounce: { schedule, cancel }. With `every`, runs start at
 * least that many ms apart: a schedule sooner than that after a run waits
 * for the time to pass, so what came last is still counted.
 */
export function debounced(run, { every = 0 } = {}) {
  let timer = null;
  let maxTimer = null;
  // Set while a run is too recent for another, and whether one is waiting.
  let resting = null;
  let owed = false;
  function cancel() {
    clearTimeout(timer);
    clearTimeout(maxTimer);
    clearTimeout(resting);
    timer = maxTimer = resting = null;
    owed = false;
  }
  const rested = () => {
    resting = null;
    if (owed) fire();
  };
  const fire = () => {
    cancel();
    if (every) {
      resting = setTimeout(rested, every);
      resting.unref?.();
    }
    run();
  };
  const wait = (ms) => {
    const handle = setTimeout(fire, ms);
    handle.unref?.();
    return handle;
  };
  return {
    schedule() {
      if (resting !== null) {
        owed = true;
        return;
      }
      clearTimeout(timer);
      timer = wait(NEW_MATCHES_DELAY_MS);
      maxTimer ??= wait(NEW_MATCHES_MAX_WAIT_MS);
    },
    cancel,
  };
}

/** Rows per ListTraffic page. */
export const PAGE_SIZE = 200;

/** The most rows the window keeps; pages far from the rows in view go. */
export const MAX_WINDOW_ROWS = PAGE_SIZE * 5;

/** The most rows a refresh in place reads (readTraffic splits it into the service's pages). */
const MAX_PAGE_ROWS = 1000;

/** How close to the window's edge the rows in view get before the next page loads. */
export const EDGE_ROWS = 60;

/** Marasi's order_by for a sort. */
export function orderBy(sort) {
  return sort.desc ? `${sort.field} desc` : sort.field;
}

/**
 * The window over `api`. `onFreshPage()` runs after a page read afresh lands,
 * so its `Excluded` is known. Navigation's jumps read a fresh
 * window themselves through `beginRead`, `isLatest`, `endRead`, `nextReset`
 * and `viewport`.
 */
export function createWindow(core, api, { onFreshPage }) {
  const { update, updateResults, track } = core;

  // Counts reads from the top, for `results.reset`.
  let resets = 0;
  // Identifies the current set of results. Each reload bumps it, so a page
  // or count read for older results is dropped.
  let generation = 0;
  // The rows in view, as indexes into the window, and whether the table is
  // scrolled to its very top. The table reports them as it scrolls.
  let viewport = { first: 0, last: 0, atTop: true };
  let loadingForward = false;
  let loadingBackward = false;
  // True while a fresh set of results is being read; pages for the old
  // window don't load meanwhile.
  let reading = false;
  // True while the current first-page read or its follow-up count belongs to a
  // non-empty query (as opposed to the live view's initial load).
  let activeReadIsQuery = false;
  // The generation of the latest first-page read.
  let firstPageGen = 0;

  // AbortControllers for in-flight reads so superseded queries, sorts, counts
  // and jumps cancel on Marasi's SQLite reader pool immediately.
  function aborter() {
    let controller = null;
    return {
      start() {
        controller?.abort();
        controller = new AbortController();
        return controller.signal;
      },
      abort() {
        controller?.abort();
        controller = null;
      },
    };
  }
  const readAbort = aborter();
  const countAbort = aborter();
  const newMatchesAbort = aborter();
  // Hidden pairs don't depend on the window, so a jump leaves their count be.
  const hiddenAbort = aborter();
  const abortAll = () => {
    readAbort.abort();
    countAbort.abort();
    newMatchesAbort.abort();
  };

  const newMatches = debounced(() => track(countNewMatches()));

  function pageRequest(query, sort, extra) {
    return {
      Query: query,
      OrderBy: orderBy(sort),
      Cursor: "",
      Direction: "forward",
      AsOf: "",
      Limit: PAGE_SIZE,
      ...extra,
    };
  }

  // The results of a first page of the running query, read from `cursor`
  // ("" for the top).
  function resultsFromPage(page, cursor, query = core.current.query.ranQuery) {
    return {
      ...emptyResults(),
      chunks: [{ items: page.Items, first: cursor ? page.PrevCursor ?? null : null, last: page.NextCursor ?? null }],
      hasBefore: Boolean(cursor),
      hasAfter: page.NextCursor != null,
      start: cursor ? null : 0,
      asOf: page.AsOf || null,
      shownAsOf: page.AsOf || null,
      query,
      excluded: page.Excluded ?? null,
      loading: false,
      indexComplete: page.IndexComplete ?? true,
    };
  }

  // The last count read: its query, as_of and exclusions, and what Marasi
  // answered. A read of the same results (a re-sort, or ⌘A on them) uses it
  // instead of counting again; forgetCount drops it after any change that
  // can move a count without moving the as_of (countChanges.js).
  let lastCount = null;
  // Counts the calls to forgetCount, so a count read across one isn't kept.
  let forgotten = 0;
  const countKey = (query, asOf) => {
    const { types = [], sources = [] } = core.current.results.excluded ?? {};
    return JSON.stringify([query, asOf, [...types].sort(), [...sources].sort()]);
  };

  /** Drops the remembered counts, after a change that may alter them. */
  function forgetCount() {
    lastCount = null;
    hiddenKept = false;
    forgotten++;
  }

  /**
   * The remembered count of `query` at `asOf` under what the rows left out,
   * as { count, capped }, or null when it isn't known exactly.
   */
  function knownCount(query, asOf) {
    if (!lastCount || lastCount.key !== countKey(query, asOf)) return null;
    return { count: lastCount.counted.Count, capped: lastCount.counted.Capped };
  }

  // The pairs live traffic has added to the results since the project
  // opened, so a count that lands after more arrived can add them.
  let joined = 0;

  /** `results` with `n` more pairs in its count, as live traffic changes it. */
  function join(results, n) {
    joined += n;
    const { count } = results;
    return { ...results, count: count && !count.capped ? { ...count, count: count.count + n } : count };
  }

  // Counts the results. The count never holds up the rows. With `reuse`, a
  // count already read for these very results is used again. Resolves to
  // Marasi's answer, or null without one.
  async function loadCount(gen, { reuse = false } = {}) {
    const { query, results } = core.current;
    const asOf = results.shownAsOf ?? "";
    const key = countKey(query.ranQuery, asOf);
    const from = joined;
    const show = (counted) => {
      updateResults((r) => ({
        ...r,
        // matchedIn: each lane's count over the whole results (LANES order),
        // provisional while the search index is behind; null when Marasi
        // sent none (lib/ledger/matchedIn.js counts the loaded rows then).
        count: {
          count: counted.Count + (counted.Capped ? 0 : joined - from),
          capped: counted.Capped,
          matchedIn: counted.MatchedIn,
          indexComplete: counted.IndexComplete,
        },
      }));
      return counted;
    };
    if (reuse && lastCount?.key === key) return show(lastCount.counted);
    const signal = countAbort.start();
    const asked = forgotten;
    try {
      const counted = await api.countTraffic(
        query.ranQuery,
        "",
        { AsOf: asOf, Exclusion: results.excluded, MatchedIn: query.ranQuery ? LANE_GROUPS : [] },
        { signal },
      );
      if (gen !== generation || counted.QueryError) return null;
      if (asked === forgotten) lastCount = { key, counted };
      return show(counted);
    } catch (err) {
      if (!isAborted(err) && gen === generation) console.error("Counting traffic failed:", err);
      return null;
    }
  }

  // Hidden pairs are never added up from events: whether a count already
  // covers a pair still on its way can't be told, so the number would drift.
  // Each arrival instead has them counted again, on the debounce, and at
  // most once every NEW_MATCHES_MAX_WAIT_MS while they keep arriving.

  // The query and exclusions `results.hidden` was counted for, whether
  // nothing has changed since (forgetCount), and whether Marasi's cap makes
  // it unknown however many more arrive.
  let hiddenFor = null;
  let hiddenKept = false;
  let hiddenCapped = false;
  // The signal of the hidden count under way, or null.
  let hiddenCounting = null;
  // Counts hidden arrivals and the counts they led to, so a slower read can
  // tell that its own as_of is behind them.
  let hiddenMoves = 0;
  // Whether hidden pairs arrived since the last such count.
  let hiddenArrived = false;
  const isHiddenFor = (text, excluded) => hiddenFor?.text === text && sameExcluded(hiddenFor.excluded, excluded);

  const hiddenPairs = debounced(() => {
    const { query, results } = core.current;
    if (hiddenCapped && isHiddenFor(query.ranQuery, results.excluded)) return;
    // One at a time, so steady traffic can't keep a slow count from landing.
    if (hiddenCounting) return hiddenPairs.schedule();
    hiddenMoves++;
    track(recountHidden());
  }, { every: NEW_MATCHES_MAX_WAIT_MS });

  // Marasi announces a pair before it is stored, so a count soon after the
  // last arrival can miss some. Another follows, until one changes nothing.
  async function recountHidden() {
    const arrived = hiddenArrived;
    hiddenArrived = false;
    const { hidden } = core.current.results;
    await countHidden();
    if (arrived || core.current.results.hidden !== hidden) hiddenPairs.schedule();
  }

  /** Has the hidden pairs counted again, after one arrived or changed. */
  function scheduleHidden() {
    hiddenMoves++;
    hiddenArrived = true;
    hiddenPairs.schedule();
  }

  /**
   * Counts the matches the rows left out, among every pair captured so far:
   * all the matches less the ones shown, both up to the same pair. `upTo` is
   * that pair, the newest when left out, and `shown` a count of the matches
   * shown up to it that was read already.
   */
  async function countHidden({ upTo = null, shown = null } = {}) {
    const text = core.current.query.ranQuery;
    const { excluded } = core.current.results;
    if (!excluded) return;
    const signal = hiddenAbort.start();
    hiddenCounting = signal;
    const asked = forgotten;
    let hidden = 0;
    let capped = false;
    if (excluded.types.length || excluded.sources.length) {
      const count = async (options) => {
        const counted = await api.countTraffic(text, "", { AsOf: upTo, ...options }, { signal });
        if (counted.QueryError) throw new Error(counted.QueryError.Message);
        return counted;
      };
      try {
        upTo ??= await api.newestID({ signal });
        shown ??= await count({ Exclusion: excluded });
        // Past the cap the number is unknown, so a second long scan is
        // skipped.
        const all = shown.Capped ? shown : await count({ IgnoreExclusion: true });
        capped = all.Capped;
        hidden = capped ? null : Math.max(0, all.Count - shown.Count);
      } catch (err) {
        if (!signal.aborted && !isAborted(err)) console.error("Counting the hidden requests failed:", err);
        hidden = null;
      }
    }
    if (signal.aborted) return;
    hiddenCounting = null;
    if (core.current.query.ranQuery !== text || !sameExcluded(core.current.results.excluded, excluded)) return;
    hiddenFor = { text, excluded };
    hiddenKept = hidden != null && asked === forgotten;
    hiddenCapped = capped;
    updateResults((r) => (r.hidden === hidden ? r : { ...r, hidden }));
  }

  // Counts results just read, and the pairs they hide. `upTo` is the newest
  // pair when the read found it, and `moves` hiddenMoves from before the read:
  // hidden pairs since then are past `upTo`, so they are counted up to the
  // newest pair instead. A read or jump that took over leaves the hidden
  // count to the debounce.
  async function countResults(gen, { reuse = false, upTo = null, moves = hiddenMoves } = {}) {
    const shown = await loadCount(gen, { reuse });
    if (gen !== generation) return hiddenPairs.schedule();
    if (reuse && hiddenKept && core.current.results.hidden != null) return;
    if (moves !== hiddenMoves) upTo = null;
    await countHidden({ upTo, shown: upTo ? shown : null });
  }

  let retryTimer = null;
  let retryIn = RETRY_MS;

  // After a failed read: while the rows aren't the running query's (none
  // were read yet, or a cleared query's are still there), reads them again
  // until Marasi answers. Nothing is known to be hidden before that, so no
  // live pair joins meanwhile.
  function retryUnread() {
    if (retryTimer !== null || core.current.results.query === core.current.query.ranQuery) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (reading) retryUnread();
      else if (core.current.results.query !== core.current.query.ranQuery) reload();
    }, retryIn);
    retryTimer.unref?.();
    retryIn = Math.min(retryIn * 2, RETRY_MAX_MS);
  }

  // The hidden count of the results shown now, when it holds for `text`
  // under `excluded` too, so a reread doesn't blank it.
  const keptHidden = (text, excluded) => (isHiddenFor(text, excluded) ? core.current.results.hidden : null);

  /**
   * Reads the first page of `text` under the current sort into a fresh
   * window, then counts it. Returns the query error, if any, and leaves
   * the earlier results in place when there is one.
   */
  async function readFirstPage(text, { onSuccess, reuseCount = false } = {}) {
    const gen = ++generation;
    const moves = hiddenMoves;
    firstPageGen = gen;
    loadingForward = loadingBackward = false;
    reading = true;
    activeReadIsQuery = text.trim() !== "";
    const signal = readAbort.start();
    countAbort.abort();
    if (!core.current.querying) update((state) => ({ ...state, querying: true }));
    // Another kind of read (a jump, rows read again in place) can take
    // over; `querying` still clears once no first-page read is left.
    const settleStale = () => {
      if (firstPageGen === gen && core.current.querying) update((state) => ({ ...state, querying: false }));
    };
    let page;
    try {
      page = await api.queryTraffic(pageRequest(text, core.current.sort), { signal });
    } catch (err) {
      if (isAborted(err) || gen !== generation) {
        settleStale();
        return null;
      }
      console.error("Reading traffic failed:", err);
      reading = false;
      update((state) => ({
        ...state,
        querying: false,
        results: { ...state.results, loading: false, failed: true },
      }));
      retryUnread();
      return { message: String(err), position: null };
    }
    if (gen !== generation) {
      settleStale();
      return null;
    }
    reading = false;
    if (page.QueryError) {
      update((state) => ({ ...state, querying: false }));
      retryUnread();
      return { message: page.QueryError.Message, position: page.QueryError.Position };
    }
    retryIn = RETRY_MS;
    viewport = { first: 0, last: 0, atTop: true };
    const hidden = keptHidden(text, page.Excluded);
    update((state) => ({
      ...(onSuccess ? onSuccess(state) : state),
      querying: false,
      results: { ...resultsFromPage(page, "", text), hidden, reset: ++resets },
    }));
    onFreshPage();
    await countResults(gen, { reuse: reuseCount, upTo: page.AsOf, moves });
    return null;
  }

  /**
   * Reads the current results again from the top. `reuseCount` keeps a count
   * already read for the same results, as a re-sort does: it only reorders.
   */
  function reload({ reuseCount = false } = {}) {
    return track(readFirstPage(core.current.query.ranQuery, { reuseCount }));
  }

  // Drops pages far from the rows in view until the window fits. A page
  // goes only when its neighbour has the cursor to read it back.
  function trim(results) {
    let { chunks, start, hasBefore, hasAfter } = results;
    let total = chunks.reduce((n, chunk) => n + chunk.items.length, 0);
    if (total <= MAX_WINDOW_ROWS) return results;
    chunks = [...chunks];
    while (total > MAX_WINDOW_ROWS && chunks.length > 1) {
      const above = viewport.first;
      const below = total - viewport.last;
      const canDropTop = chunks[1].first != null && chunks[0].items.length <= above;
      const lastChunk = chunks.at(-1);
      const canDropBottom =
        chunks.at(-2).last != null && lastChunk.items.length <= below;
      if (canDropTop && (above >= below || !canDropBottom)) {
        const dropped = chunks.shift().items.length;
        total -= dropped;
        start = start == null ? null : start + dropped;
        hasBefore = true;
        viewport = { ...viewport, first: viewport.first - dropped, last: viewport.last - dropped };
      } else if (canDropBottom) {
        total -= chunks.pop().items.length;
        hasAfter = true;
      } else {
        break;
      }
    }
    return { ...results, chunks, start, hasBefore, hasAfter };
  }

  /** Loads the page below the window. */
  async function loadForward() {
    const r = core.current.results;
    const edge = r.chunks.at(-1)?.last;
    if (!r.hasAfter || !edge || loadingForward || reading || r.failed) return;
    const gen = generation;
    loadingForward = true;
    let page;
    try {
      page = await api.queryTraffic(
        pageRequest(core.current.query.ranQuery, core.current.sort, { Cursor: edge, AsOf: r.asOf ?? "", Exclusion: r.excluded }),
      );
      if (page.QueryError) throw new Error(page.QueryError.Message);
    } catch (err) {
      console.error("Loading more traffic failed:", err);
      if (gen === generation) {
        loadingForward = false;
        updateResults((r) => ({ ...r, failed: true }));
      }
      return;
    }
    if (gen !== generation) return;
    loadingForward = false;
    updateResults((r) => {
      const loaded = tableRowIndexMap(core.current);
      const items = page.Items.filter((item) => !loaded.has(String(item.ID)));
      return trim({
        ...r,
        chunks: [...r.chunks, { items, first: page.PrevCursor ?? edge, last: page.NextCursor ?? null }],
        hasAfter: page.NextCursor != null,
        indexComplete: page.IndexComplete ?? r.indexComplete,
      });
    });
  }

  /** Loads the page above the window. */
  async function loadBackward() {
    const r = core.current.results;
    if (!r.hasBefore || loadingBackward || reading || r.failed) return;
    const edge = r.chunks[0]?.first;
    // Only a page read from the top lacks its first cursor; the rows above
    // it are new pairs, so read the top again.
    if (!edge) return reload();
    const gen = generation;
    loadingBackward = true;
    let page;
    try {
      page = await api.queryTraffic(
        pageRequest(core.current.query.ranQuery, core.current.sort, {
          Cursor: edge,
          Direction: "backward",
          // Use shownAsOf so live pairs that joined the top and were later
          // trimmed are read back when scrolling up.
          AsOf: r.shownAsOf ?? r.asOf ?? "",
          Exclusion: r.excluded,
        }),
      );
      if (page.QueryError) throw new Error(page.QueryError.Message);
    } catch (err) {
      console.error("Loading earlier traffic failed:", err);
      if (gen === generation) {
        loadingBackward = false;
        updateResults((r) => ({ ...r, failed: true }));
      }
      return;
    }
    if (gen !== generation) return;
    loadingBackward = false;
    const loaded = tableRowIndexMap(core.current);
    const items = page.Items.filter((item) => !loaded.has(String(item.ID)));
    const hasBefore = page.PrevCursor != null;
    viewport = { ...viewport, first: viewport.first + items.length, last: viewport.last + items.length };
    updateResults((r) =>
      trim({
        ...r,
        chunks: [{ items, first: page.PrevCursor ?? null, last: page.NextCursor ?? edge }, ...r.chunks],
        hasBefore,
        start: !hasBefore ? 0 : r.start == null ? null : r.start - items.length,
        indexComplete: page.IndexComplete ?? r.indexComplete,
      }),
    );
  }

  // Loads what the rows in view need: the page past either edge they near,
  // or, back at the top of the newest-first live view, the new pairs.
  function loadAround() {
    const r = core.current.results;
    if (r.loading || reading) return;
    const rows = tableRows(core.current);
    if (
      newMatchesKind(core.current) === "top" &&
      viewport.atTop &&
      !r.hasBefore &&
      r.newCount > 0
    ) {
      reload();
      return;
    }
    if (r.hasAfter && viewport.last >= rows.length - EDGE_ROWS) track(loadForward());
    if (r.hasBefore && viewport.first < EDGE_ROWS) track(loadBackward());
  }

  /** Counts the matches captured after the newest pair the table shows. */
  async function countNewMatches() {
    newMatches.cancel();
    const gen = generation;
    const r = core.current.results;
    if (r.loading || reading) return;
    const signal = newMatchesAbort.start();
    let counted;
    try {
      counted = await api.countTraffic(
        core.current.query.ranQuery,
        r.shownAsOf ?? "",
        { Exclusion: r.excluded },
        { signal },
      );
    } catch (err) {
      if (isAborted(err) || gen !== generation) return;
      console.error("Counting new matches failed:", err);
      return;
    }
    if (gen !== generation || counted.QueryError) return;
    updateResults((r) =>
      r.newCount === counted.Count && r.newCapped === counted.Capped
        ? r
        : { ...r, newCount: counted.Count, newCapped: counted.Capped },
    );
    loadAround();
  }

  /**
   * Shows the new matches in place: reads the results again under a new
   * as_of, from the nearest cursor above the top row in view, so that row
   * stays in the window (the table keeps it at the top). The rows above
   * load backward as the researcher scrolls up.
   */
  function showNewMatches() {
    return readInPlace({ asOf: "" });
  }

  /**
   * Reads the rows again in place up to the newest pair shown, as after a
   * bulk change: rows a change removed from the results go, and the view
   * stays where it is. Falls back to a reload.
   */
  async function refresh() {
    const r = core.current.results;
    if (r.loading || r.failed || !r.shownAsOf) return reload();
    const ok = await track(readInPlace({ asOf: r.shownAsOf, keepNew: true }));
    if (!ok) await reload();
  }

  // Reads the results again from the nearest cursor above the top row in
  // view, under `asOf` ("" for a new one). `keepNew` keeps the new-match
  // count, which a read under the same as_of leaves as it was. Returns false
  // when the read failed.
  async function readInPlace({ asOf, keepNew = false }) {
    const r = core.current.results;
    const rows = tableRows(core.current);
    const top = Math.min(Math.max(viewport.first, 0), Math.max(rows.length - 1, 0));
    const at = locate(r.chunks, top);
    let cursor = "";
    let from = 0;
    if (at && at.k > 0 && r.chunks[at.c].first) {
      cursor = r.chunks[at.c].first;
      from = at.start + 1;
    } else if (at && at.c > 0 && r.chunks[at.c - 1].last) {
      cursor = r.chunks[at.c - 1].last;
      from = at.start;
    }
    const limit = Math.min(MAX_PAGE_ROWS, top - from + PAGE_SIZE);
    const gen = ++generation;
    const moves = hiddenMoves;
    loadingForward = loadingBackward = false;
    reading = true;
    activeReadIsQuery = core.current.query.ranQuery.trim() !== "";
    const signal = readAbort.start();
    countAbort.abort();
    let page;
    try {
      page = await api.queryTraffic(
        pageRequest(core.current.query.ranQuery, core.current.sort, { Cursor: cursor, Limit: limit, AsOf: asOf }),
        { signal },
      );
      if (page.QueryError) throw new Error(page.QueryError.Message);
    } catch (err) {
      if (isAborted(err) || gen !== generation) return true;
      console.error("Reading the rows again failed:", err);
      reading = false;
      return false;
    }
    if (gen !== generation) return true;
    reading = false;
    viewport = { ...viewport, first: top - from, last: viewport.last - from };
    // Rows that leave out something else now have other new matches too.
    if (keepNew && !sameExcluded(core.current.results.excluded, page.Excluded)) newMatches.schedule();
    const hidden = keptHidden(core.current.query.ranQuery, page.Excluded);
    updateResults((r) => ({
      ...resultsFromPage(page, cursor),
      reset: r.reset,
      hidden,
      ...(keepNew ? { newCount: r.newCount, newCapped: r.newCapped } : {}),
    }));
    onFreshPage();
    await countResults(gen, { upTo: asOf ? null : page.AsOf, moves });
    return true;
  }

  /**
   * Back to the top of the newest-first live view with its new pairs: reads
   * the top again.
   */
  function goToTop() {
    viewport = { first: 0, last: 0, atTop: true };
    return reload();
  }

  return {
    pageRequest,
    resultsFromPage,
    readFirstPage,
    reload,
    forgetCount,
    knownCount,
    trim,
    join,
    loadAround,
    countNewMatches,
    scheduleNewMatches: newMatches.schedule,
    scheduleHidden,
    showNewMatches,
    refresh,
    readInPlace,
    goToTop,

    /**
     * Cancels an in-flight query read or its follow-up count when the
     * researcher resumes typing, so a superseded mid-word query neither
     * flashes stale rows nor keeps Marasi's reader pool busy. Leaves an
     * initial live-view load alone.
     */
    cancelQueryRead: () => {
      if (!activeReadIsQuery) return;
      generation++;
      reading = false;
      loadingForward = loadingBackward = false;
      readAbort.abort();
      countAbort.abort();
      if (core.current.querying) update((state) => ({ ...state, querying: false }));
    },

    // A read that replaces the window (a jump): it bumps the generation, so
    // pages and counts read for the old window are dropped, and holds off
    // paging until `endRead`.
    beginRead: () => {
      const gen = ++generation;
      loadingForward = loadingBackward = false;
      reading = true;
      activeReadIsQuery = false;
      abortAll();
      return gen;
    },
    isLatest: (gen) => gen === generation,
    endRead: () => {
      reading = false;
      retryUnread();
    },
    nextReset: () => ++resets,
    get reading() {
      return reading;
    },
    get viewport() {
      return viewport;
    },
    set viewport(next) {
      viewport = next;
    },

    // A project switch: reads under way are dropped and paging starts again.
    reset: () => {
      generation++;
      abortAll();
      hiddenAbort.abort();
      hiddenFor = hiddenCounting = null;
      hiddenArrived = false;
      forgetCount();
      reading = false;
      activeReadIsQuery = false;
      newMatches.cancel();
      hiddenPairs.cancel();
      clearTimeout(retryTimer);
      retryTimer = null;
      retryIn = RETRY_MS;
      loadingForward = loadingBackward = false;
      viewport = { first: 0, last: 0, atTop: true };
    },
  };
}
