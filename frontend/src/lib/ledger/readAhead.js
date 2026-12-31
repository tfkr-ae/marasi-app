// The Ledger drawer's reads of its pair. Over a slow connection every step
// through the rows waited for a round trip, so once the shown pair is read
// the next rows in the direction of the last step are read into the drawer's
// detailsCache.js. A step onto a row whose read is still on its way takes
// that read over. Reads ahead stop at a jump, and whenever the shown pair
// needs a read of its own, so they never compete with it.
import { isAborted } from "../service/errors.js";
import { isNotFound } from "../reconnectRead.js";
import { sameID } from "./pairs.js";

/** How many rows ahead to read, which is also the most reads ahead at once. */
export const ROWS_AHEAD = 2;
/** A longer response isn't read ahead: it would crowd the cache and hold up a slow link. */
export const MAX_LENGTH = 128 * 1024;
/** Milliseconds a read must take before reading ahead is worth it: a local service answers sooner. */
export const SLOW_READ_MS = 30;

// Marasi can announce a response before it has stored it. Such a read must
// not stand for the row once the response is there.
const lacksResponse = (row, details) => Number(row.StatusCode) > 0 && !details.Response?.Raw;

/**
 * `read(id, { signal })` gives a pair's details, or null when it is gone.
 * `rowAt(id, offset)` is the table's row `offset` below the one with this ID,
 * or undefined. `cache` is a createDetailsCache().
 */
export function createPairReads({ read, rowAt, cache, now = () => performance.now() }) {
  const ahead = new Map(); // row -> { controller, details }
  // Rows read ahead once: one the cache had no room for, or whose read
  // failed, isn't read ahead again at the next step. Reset on reconnect.
  let tried = new WeakSet();
  let shown = null;
  let own = null; // the shown pair's read under way
  let token = 0; // bumped on every show, retry, or stop so superseded reads exit cleanly
  // Whether the shown pair's read failed transiently (distinct from 404/null).
  let failed = false;
  let step = 0; // 1 down, -1 up, 0 after a jump
  let readMs = 0;

  function start(row) {
    const controller = new AbortController();
    const from = now();
    const details = read(row.ID, { signal: controller.signal }).then((value) => {
      readMs = now() - from;
      return value;
    });
    return { controller, details };
  }

  const nextRows = () =>
    step === 0 ? [] : Array.from({ length: ROWS_AHEAD }, (_, i) => rowAt(shown.ID, step * (i + 1))).filter(Boolean);

  function cancel(keep = []) {
    for (const [row, { controller }] of ahead) {
      if (keep.includes(row)) continue;
      ahead.delete(row);
      tried.delete(row);
      controller.abort();
    }
  }

  function readAhead() {
    const rows = nextRows();
    cancel(rows);
    if (readMs < SLOW_READ_MS) return;
    for (const row of rows) {
      if (tried.has(row) || cache.has(row.ID, row) || Number(row.Length) > MAX_LENGTH) continue;
      tried.add(row);
      const reading = start(row);
      // Resolves to null when it failed: the pair is then read when shown.
      reading.details = reading.details
        .then((details) => {
          if (!details || lacksResponse(row, details)) return null;
          if (ahead.get(row) === reading) cache.set(row.ID, row, details);
          return details;
        })
        .catch(() => null)
        .finally(() => ahead.get(row) === reading && ahead.delete(row));
      ahead.set(row, reading);
    }
  }

  async function finish(row, taken) {
    const myToken = ++token;
    const current = () => token === myToken && shown === row;
    try {
      own = taken ?? start(row);
      let details = await own.details;
      if (!details && taken && current()) {
        cancel();
        own = start(row);
        details = await own.details;
      }
      if (details) cache.set(row.ID, row, details);
      if (!current()) return undefined;
      own = null;
      failed = false;
      if (details) readAhead();
      return details ?? null;
    } catch (error) {
      if (isAborted(error)) return undefined;
      if (isNotFound(error)) {
        if (!current()) return undefined;
        own = null;
        failed = false;
        return null;
      }
      console.error("Reading the request failed:", error);
      if (!current()) return undefined;
      own = null;
      failed = true;
      return null;
    }
  }

  return {
    /**
     * The details of `row`, now the shown pair: at once when they are kept,
     * else a promise of them, of null when reading failed or the pair is
     * gone, or of undefined once another pair is shown.
     */
    show(row) {
      token++;
      own?.controller.abort();
      own = null;
      failed = false;
      const to = (offset) => shown && sameID(rowAt(shown.ID, offset)?.ID, row.ID);
      step = to(1) ? 1 : to(-1) ? -1 : 0;
      shown = row;
      const kept = cache.get(row.ID, row);
      if (kept) {
        readAhead();
        return kept;
      }
      const taken = ahead.get(row);
      ahead.delete(row);
      cancel(taken ? nextRows() : []);
      return finish(row, taken);
    },

    /**
     * Retries the shown pair once after a reconnect if its read failed
     * transiently or is still in flight from before the reconnect. Returns
     * null when the pair is already loaded, settled as missing (404), or the
     * drawer is closed; otherwise a promise matching `show`.
     */
    retry(nextRow = shown) {
      if (!shown) return null;
      if (nextRow && sameID(nextRow.ID, shown.ID)) shown = nextRow;
      if (!failed && !own) return null;
      token++;
      own?.controller.abort();
      own = null;
      failed = false;
      tried = new WeakSet();
      cancel();
      return finish(shown, null);
    },

    /** Ends every read under way; the drawer closed. */
    stop() {
      token++;
      own?.controller.abort();
      own = null;
      shown = null;
      failed = false;
      cancel();
    },
  };
}
