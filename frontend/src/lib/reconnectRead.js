// Reconnect-aware request and note readers for drawers and Logbook viewers:
// a transient read failure (network drop, timeout, server error) settles to an
// error state and automatically retries once when the service's event stream
// reopens (`stream.open`). Already-loaded values and 404/missing pairs are
// never refetched on reconnect, and stale retries are ignored if the user
// switches targets mid-flight.
import { writable } from "svelte/store";
import { isAborted } from "./service/errors.js";
import { sameID } from "./ledger/pairs.js";

/** Whether `err` means the pair or resource is genuinely gone (HTTP 404). */
export const isNotFound = (err) => err?.code === "not_found" || err?.status === 404;

/**
 * Single-target reader (ArmoryDrawer details, PairNote, RequestPair, RequestStepper).
 *
 * Store value: `{ value, loading, failed }`:
 * - `value`: `undefined` while loading (or when no target is selected), the
 *   loaded value (including `""` for an empty note), or `null` when missing
 *   (404) or failed.
 * - `loading`: `true` while a read for the current target is in flight.
 * - `failed`: `true` only after a transient (non-404, non-aborted) error.
 */
export function createRetryableRead({
  read,
  onReconnect = null,
  canRetry = null,
  onError = null,
  sameTarget = sameID,
}) {
  let state = { value: undefined, loading: false, failed: false };
  const store = writable(state);
  const set = (next) => store.set((state = next));

  let target = null;
  let key;
  let hasTarget = false;
  let seq = 0;
  let destroyed = false;

  async function run(id, { reset }) {
    const current = ++seq;
    set({
      value: reset ? undefined : state.value,
      loading: true,
      failed: false,
    });
    try {
      const value = await read(id);
      if (destroyed || current !== seq) return;
      set({ value: value ?? null, loading: false, failed: false });
    } catch (error) {
      if (destroyed || current !== seq || isAborted(error)) return;
      if (isNotFound(error)) {
        set({ value: null, loading: false, failed: false });
        return;
      }
      onError?.(error);
      set({ value: null, loading: false, failed: true });
    }
  }

  function sync(nextTarget, { key: nextKey = undefined, force = false } = {}) {
    if (destroyed) return;
    if (nextTarget == null) {
      if (!hasTarget && !state.loading && state.value === undefined && !state.failed) return;
      seq++;
      target = null;
      key = undefined;
      hasTarget = false;
      set({ value: undefined, loading: false, failed: false });
      return;
    }
    const moved = !hasTarget || !sameTarget(target, nextTarget);
    if (!moved && key === nextKey && !force) return;
    target = nextTarget;
    key = nextKey;
    hasTarget = true;
    run(nextTarget, { reset: moved || state.value === null });
  }

  function retry({ reset = true } = {}) {
    if (destroyed || !hasTarget || target == null) return;
    run(target, { reset });
  }

  function retryOnReconnect() {
    if (destroyed || !hasTarget || target == null) return;
    if (canRetry && !canRetry(state)) return;
    if (!state.failed && !state.loading) return;
    run(target, { reset: true });
  }

  const stopReconnect = onReconnect ? onReconnect(retryOnReconnect) : null;

  return {
    subscribe: store.subscribe,
    sync,
    retry,
    retryOnReconnect,
    destroy() {
      destroyed = true;
      seq++;
      stopReconnect?.();
    },
  };
}

/**
 * Multi-target row map reader (RequestList, RecordEvidence, LinkRequestsPopover,
 * RetestLinkPopover).
 *
 * Store value: plain object `{ [id]: { status, value } }` where `status` is
 * `"loading" | "loaded" | "missing" | "failed"`.
 */
export function createRetryableRowMap({ read, onReconnect = null, onError = null }) {
  let rows = {};
  const store = writable(rows);
  const seqs = new Map();
  let currentIds = [];
  let destroyed = false;

  const setRow = (id, entry) => {
    rows = { ...rows, [id]: entry };
    store.set(rows);
  };

  async function load(id) {
    if (destroyed || id == null) return;
    const key = String(id);
    const current = (seqs.get(key) ?? 0) + 1;
    seqs.set(key, current);
    setRow(id, { status: "loading", value: null });
    try {
      const value = await read(id);
      if (destroyed || seqs.get(key) !== current) return;
      setRow(id, value == null ? { status: "missing", value: null } : { status: "loaded", value });
    } catch (error) {
      if (destroyed || seqs.get(key) !== current || isAborted(error)) return;
      if (isNotFound(error)) {
        setRow(id, { status: "missing", value: null });
        return;
      }
      onError?.(error);
      setRow(id, { status: "failed", value: null });
    }
  }

  function sync(ids = []) {
    if (destroyed) return;
    currentIds = ids;
    for (const id of ids) {
      if (!(id in rows)) load(id);
    }
  }

  function seed(id, value) {
    if (destroyed || id == null) return;
    const key = String(id);
    seqs.set(key, (seqs.get(key) ?? 0) + 1);
    setRow(id, { status: "loaded", value });
  }

  function retry(id) {
    if (destroyed || id == null) return;
    if (rows[id]?.status === "failed") load(id);
  }

  function retryFailed() {
    if (destroyed) return;
    for (const id of currentIds) {
      const status = rows[id]?.status;
      if (status === "failed" || status === "loading") load(id);
    }
  }

  const stopReconnect = onReconnect ? onReconnect(retryFailed) : null;

  return {
    subscribe: store.subscribe,
    sync,
    seed,
    retry,
    retryFailed,
    destroy() {
      destroyed = true;
      seqs.clear();
      stopReconnect?.();
    },
  };
}
