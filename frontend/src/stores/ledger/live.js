// Live traffic and other clients' changes: buffered request and response events, flushes, and in-place row patches from the stream.
import { webSocketMetadataPatch } from "../../lib/websocket/metadataPatch.js";
import { hiddenBy } from "../../lib/ledger/contentTypes.js";
import { sourceOf } from "../../lib/ledger/sources.js";
import { isSuperseded } from "../../lib/service/errors.js";
import { sameID } from "../../lib/ledger/pairs.js";
import { readAnswered } from "../answeredRead.js";
import { mapChunks, tableRowIndexMap, tableRows } from "./state.js";
import { newMatchesKind } from "./selectors.js";
import { debounced, MAX_WINDOW_ROWS, NEW_MATCHES_MAX_WAIT_MS } from "./window.js";

/** How often buffered request and response events reach the table. */
export const FLUSH_INTERVAL_MS = 200;

/**
 * How long the Ledger waits after another client's bulk change
 * (traffic.changed) before reading the rows again, so a burst reads once.
 */
export const EVENT_SETTLE_MS = 300;

// Past this many buffered events, they reach the table at once.
const MAX_BUFFERED = 500;

/**
 * The stream's traffic over the window `win`; `setSelection` replaces the
 * selection, and `loadTypeCounts` reads the Hidden menu's counts again.
 */
export function createLive(core, api, win, { setSelection, loadTypeCounts }) {
  const { update, updateResults, track } = core;
  const { trim, join, scheduleNewMatches, scheduleHidden, readInPlace, refresh } = win;

  // Request and response events wait here until the next flush, so a burst
  // of traffic updates the table once.
  let requestBuffer = [];
  let responseBuffer = new Map();
  const typeCounts = debounced(() => track(loadTypeCounts()), { every: NEW_MATCHES_MAX_WAIT_MS });

  /**
   * Moves buffered requests and responses into the table. Responses fill in
   * loaded rows in place. At the top of the newest-first live view, new
   * pairs join at the top; anywhere else, new matches are counted.
   *
   * Live pairs joining the top leave the results' as_of alone, so the pages
   * below still agree; they raise `shownAsOf` instead. Once they push the
   * window past MAX_WINDOW_ROWS, the top page is read again in place under
   * a new as_of, so the oldest rows go and load back by cursor.
   *
   * A hidden source's pairs never reach the table, and a pair whose response
   * shows a hidden content type leaves the live view. Either has the hidden
   * pairs counted again, as does a hidden source's response, which the query
   * can match. No pair joins rows that aren't the live view's: none read yet,
   * so what is hidden isn't known, or those of a query being cleared.
   */
  function flush() {
    if (requestBuffer.length === 0 && responseBuffer.size === 0) return false;
    const live = newMatchesKind(core.current) === "top";
    // A read under way replaces the rows; pairs arriving meanwhile wait
    // for it, so the ones it leaves out still join the top. Return true so
    // the on-demand timer re-arms until the read finishes.
    if (live && win.reading) return true;
    const r = core.current.results;
    const { types, sources } = r.excluded ?? { types: [], sources: [] };
    const leftOut = (pair) => sources.includes(sourceOf(pair.Metadata));
    const requests = requestBuffer.filter((req) => !leftOut(req));
    const responses = new Map([...responseBuffer].filter(([, res]) => !leftOut(res)));
    const hides =
      requests.length < requestBuffer.length ||
      responses.size < responseBuffer.size ||
      [...responses.values()].some((res) => hiddenBy(res.ContentType, types));
    // The Hidden menu counts each source's requests, hidden or not.
    const { typeCounts: counted, sourcesSupported } = core.current;
    if (counted.loaded && sourcesSupported && requestBuffer.some((req) => sourceOf(req.Metadata))) typeCounts.schedule();
    requestBuffer = [];
    responseBuffer = new Map();

    const showAtTop =
      live && r.query === "" && r.excluded && !r.loading && !r.hasBefore && win.viewport.atTop && r.newCount === 0;

    updateResults((r) => {
      let chunks = r.chunks;
      let dropped = 0;
      if (responses.size > 0) {
        chunks = mapChunks(chunks, (item) => {
          const res = responses.get(item.ID);
          if (!res) return item;
          const next = { ...item, ...res };
          // The live view drops a pair once its response shows the
          // exclusion hides it.
          if (!live || !hiddenBy(next.ContentType, types)) return next;
          dropped += 1;
          return null;
        });
      }
      if (chunks !== r.chunks) r = { ...r, chunks };
      if (dropped) r = join(r, -dropped);
      if (!showAtTop || requests.length === 0) return r;
      // A pair joins once, however many times its request event came.
      const loaded = tableRowIndexMap({ results: { chunks } });
      const seen = new Set();
      const fresh = [];
      for (const req of requests) {
        const key = String(req.ID);
        if (loaded.has(key) || seen.has(key)) continue;
        seen.add(key);
        fresh.push(req);
      }
      const arrived = fresh
        .map((req) => (responses.has(req.ID) ? { ...req, ...responses.get(req.ID) } : req))
        .filter((pair) => !hiddenBy(pair.ContentType, types))
        .sort((a, b) => (String(a.ID) < String(b.ID) ? 1 : -1));
      if (arrived.length === 0) return r;
      r = join(r, arrived.length);
      const [top, ...rest] = chunks.length ? chunks : [{ items: [], first: null, last: null }];
      const newest = String(arrived[0].ID);
      return trim({
        ...r,
        chunks: [{ ...top, items: [...arrived, ...top.items] }, ...rest],
        shownAsOf: r.shownAsOf && r.shownAsOf > newest ? r.shownAsOf : newest,
      });
    });
    if (hides) scheduleHidden();
    if (!showAtTop) {
      if (requests.length || responses.size) scheduleNewMatches();
    } else if (tableRows(core.current).length > MAX_WINDOW_ROWS) track(readInPlace({ asOf: "" }));
  }

  // A live response carries no body; the drawer's copy of the focused
  // pair's response gains its raw text from the full pair, read on the
  // connection that announced it. Dropped when the drawer or the connection
  // has moved on meanwhile.
  async function readIncomingBody(res) {
    if (!api.getRawDetails) return;
    const link = api.bind?.();
    const isLive = () => link?.live() ?? true;
    const waitsOnIt = () => isLive() && core.current.selection.incomingResponse?.ID === res.ID;
    let details;
    try {
      details = await readAnswered(() => api.getRawDetails(res.ID, { link }), waitsOnIt);
    } catch (err) {
      if (!isSuperseded(err)) console.error("Reading the response failed:", err);
      return;
    }
    if (!isLive()) return;
    const incoming = core.current.selection.incomingResponse;
    if (!details || incoming?.ID !== res.ID) return;
    setSelection({
      ...core.current.selection,
      incomingResponse: {
        ...incoming,
        Raw: details.Response?.Raw ?? "",
        RawBytes: details.Response?.RawBytes ?? null,
      },
    });
  }

  /**
   * Merges `patch` into the Metadata of the loaded pair with this ID.
   */
  function patchMetadata(id, patch) {
    patchPairs([String(id)], (item) => ({ ...item, Metadata: { ...(item.Metadata || {}), ...patch } }));
  }

  // Applies `fn` to the loaded rows with these IDs, and to the drawer's pair
  // when a jump opened it outside them. `fn` returns the item itself when
  // nothing changes.
  function patchPairs(ids, fn) {
    const wanted = new Set(ids);
    update((state) => {
      const chunks = mapChunks(state.results.chunks, (item) => (wanted.has(String(item.ID)) ? fn(item) : item));
      const outside = state.focusRow;
      const focusRow = outside && wanted.has(String(outside.ID)) ? fn(outside) : outside;
      if (chunks === state.results.chunks && focusRow === outside) return state;
      return { ...state, results: { ...state.results, chunks }, focusRow };
    });
  }

  // Another client's bulk change (traffic.changed: a highlight, note,
  // metadata, link, unlink or delete) names its selection but not the new
  // values, so the rows are read again in place once the burst settles,
  // keeping the scroll, selection and drawer.
  // Our own bulk actions already refresh or patch in place, so we suppress
  // their immediate SSE echo rather than running a duplicate full refresh
  // and count right behind our own write.
  let changedTimer = null;
  let suppressOwnUntil = 0;
  let suppressOwnCount = 0;
  function noteOwnBulkChange() {
    suppressOwnCount += 1;
    suppressOwnUntil = Date.now() + 2000;
  }
  function onTrafficChanged() {
    if (suppressOwnCount > 0 && Date.now() <= suppressOwnUntil) {
      suppressOwnCount -= 1;
      return;
    }
    suppressOwnCount = 0;
    clearTimeout(changedTimer);
    changedTimer = setTimeout(() => {
      changedTimer = null;
      refresh();
    }, EVENT_SETTLE_MS);
  }

  // metadata.updated carries the pair's whole stored metadata.
  function onMetadataUpdated({ id, metadata }) {
    patchPairs([String(id)], (item) => ({ ...item, Metadata: metadata ?? {} }));
  }

  // A note event makes a new row even when has_note stays, so an open
  // drawer reads the new text (unless its note editor holds an edit).
  const onNoteUpdated = ({ id, note }) => patchMetadata(id, { has_note: note ? 1 : 0 });
  const onNoteDeleted = ({ id }) => patchMetadata(id, { has_note: 0 });

  // The search index finished: results read while it was building may miss
  // older pairs, so those are read again.
  function onIndexComplete() {
    const r = core.current.results;
    if (r.indexComplete || r.loading) return;
    track(refresh());
  }

  return {
    flush,
    patchMetadata,
    patchPairs,
    noteOwnBulkChange,
    onTrafficChanged,
    onMetadataUpdated,
    onNoteUpdated,
    onNoteDeleted,
    onIndexComplete,

    // Traffic events. They reach the table on the next flush, or at once
    // when the buffer is full.
    onRequest: (req) => {
      requestBuffer.push(req);
      if (requestBuffer.length > MAX_BUFFERED) flush();
    },
    onResponse: (res) => {
      if (sameID(core.current.selection.focus, res.ID)) {
        setSelection({ ...core.current.selection, incomingResponse: res });
        track(readIncomingBody(res));
      }
      responseBuffer.set(res.ID, res);
      if (responseBuffer.size > MAX_BUFFERED) flush();
    },
    // A streamed_pair.* event replaces its row's streamed state. The
    // pair's request may still wait in the buffer, as started follows
    // traffic.request straight away, so a buffered request takes it too.
    onStreamedPair: ({ ID, Streamed } = {}) => {
      if (ID == null) return;
      requestBuffer = requestBuffer.map((req) => (sameID(req.ID, ID) ? { ...req, Streamed } : req));
      patchPairs([String(ID)], (item) => ({ ...item, Streamed }));
    },
    // A websocket.opened, websocket.closed or websocket.handshake_ended event changes its upgrade row.
    patchWebSocketMetadata: (conn) => {
      if (!conn?.RequestID) return;
      // The upgrade request may still be waiting in the buffer; a failed
      // handshake's websocket.handshake_ended arrives right behind it.
      flush();
      patchMetadata(conn.RequestID, webSocketMetadataPatch(conn));
    },

    // A project switch: buffered events and a pending reread go.
    reset: () => {
      clearTimeout(changedTimer);
      changedTimer = null;
      suppressOwnCount = 0;
      suppressOwnUntil = 0;
      requestBuffer = [];
      responseBuffer = new Map();
      typeCounts.cancel();
    },
  };
}
