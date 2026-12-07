// Match counts for a menu's queries, read after a project load so the menu
// opens with numbers, and again while it is open; a change while it is
// closed only marks them stale until it opens. The store holds { [query]: count }: { count,
// capped }, { error } for a query Marasi rejects, or null when it couldn't
// be counted; `stale: true` marks the last run's count while a recount
// reads its new one. A query without an entry hasn't been counted yet.
// The Saved queries, Highlights and Marks menus each keep one.
import { writable } from "svelte/store";
import { isAborted } from "../lib/service/errors.js";

// How many queries count at once: enough that a menu fills fast, few enough
// that the Ledger's own reads aren't held up.
const CONCURRENCY = 4;
// How long schedule waits, so a burst of traffic or edits counts once.
export const COUNT_DELAY_MS = 1500;

/**
 * A small async semaphore shared across background match-count preloaders so
 * closed toolbar menus never saturate Marasi's 4-connection SQLite reader pool.
 */
export function createCountGate(limit = 2) {
  let active = 0;
  const queue = [];
  return async function run(fn) {
    if (active >= limit) {
      await new Promise((resolve) => queue.push(resolve));
    }
    active++;
    try {
      return await fn();
    } finally {
      active--;
      const next = queue.shift();
      if (next) next();
    }
  };
}

/**
 * Shared gate for closed-menu background count preloading across Highlights,
 * Marks and Saved queries (at most 2 background counts in flight total).
 */
export const backgroundCountGate = createCountGate(2);

/**
 * `queries()` lists the queries to count at the start of each run;
 * `count(query, { signal })` resolves to { count, capped }, { error } or null,
 * and a count that throws shows as null.
 */
export function createMatchCounts({
  queries,
  count,
  timers = globalThis,
  delay = COUNT_DELAY_MS,
  gate = null,
}) {
  let current = {};
  const { subscribe, set: setStore } = writable(current);
  function set(next) {
    if (next === current) return;
    current = next;
    setStore(next);
  }
  function update(fn) {
    set(fn(current));
  }

  let run = 0;
  let runAbort = null;
  let open = false;

  /**
   * Counts every query, CONCURRENCY at a time, filling the store as each
   * returns. The last run's counts stay, marked stale, until their new ones
   * arrive, so a recount never blanks a number; a query no longer listed
   * loses its count. A newer load, or clear, stops this one and aborts its
   * in-flight HTTP calls on the service.
   */
  async function load() {
    const thisRun = ++run;
    runAbort?.abort();
    const controller = new AbortController();
    runAbort = controller;
    const { signal } = controller;
    const list = [...new Set(queries())];
    const nextInitial = {};
    for (const q of list) {
      if (current[q]) nextInitial[q] = current[q].stale ? current[q] : { ...current[q], stale: true };
    }
    if (Object.keys(nextInitial).length > 0 || Object.keys(current).length > 0) set(nextInitial);
    let next = 0;
    const useGate = !open && gate;
    const limit = Math.min(CONCURRENCY, list.length);
    async function worker() {
      while (next < list.length && thisRun === run) {
        const query = list[next++];
        let result = null;
        try {
          const runOne = () => (thisRun === run ? count(query, { signal }) : null);
          result = (await (useGate && !open ? gate(runOne) : runOne())) ?? null;
        } catch (error) {
          if (isAborted(error) || thisRun !== run) return;
          console.error(`counting ${query}:`, error);
        }
        if (thisRun !== run) return;
        update((counts) => ({ ...counts, [query]: result }));
      }
    }
    await Promise.all(Array.from({ length: limit }, worker));
  }

  let pending = null;
  let scheduledRun = null;
  let again = false;
  /**
   * Loads after `delay`, once for a burst of calls, such as a project load or
   * a resync, so the menu opens with numbers. A scheduled load never stops one
   * already running: a call meanwhile waits for it to finish, then for
   * `delay` again, so steady traffic can't keep every run from finishing.
   */
  function schedule() {
    if (scheduledRun) {
      again = true;
      return;
    }
    if (pending !== null) return;
    pending = timers.setTimeout(() => {
      pending = null;
      const thisRun = load();
      scheduledRun = thisRun;
      thisRun.finally(() => {
        if (scheduledRun !== thisRun) return;
        scheduledRun = null;
        if (again) {
          again = false;
          schedule();
        }
      });
    }, delay);
  }

  /** Whether the menu showing the counts is open; only an open menu recounts on a change. */
  function setOpen(value) {
    open = Boolean(value);
  }

  /**
   * After new traffic or another client's change: every count is marked
   * stale, and only an open menu recounts. A closed menu recounts when it
   * opens, so counts nobody is looking at never keep Marasi busy.
   */
  function changed() {
    // Skip cloning and notifying subscribers when nothing fresh is left to mark
    // stale, avoiding thousands of allocations/sec during live capture.
    let needsStale = false;
    for (const key in current) {
      const c = current[key];
      if (c && !c.stale) {
        needsStale = true;
        break;
      }
    }
    if (needsStale) {
      const next = {};
      for (const key in current) {
        const c = current[key];
        next[key] = c && !c.stale ? { ...c, stale: true } : c;
      }
      set(next);
    }
    if (open) schedule();
  }

  /** Forgets every count and stops counting, as a project switch does. */
  function clear() {
    run++;
    runAbort?.abort();
    runAbort = null;
    if (pending !== null) timers.clearTimeout(pending);
    pending = null;
    scheduledRun = null;
    again = false;
    set({});
  }

  return { subscribe, load, schedule, changed, setOpen, clear };
}
