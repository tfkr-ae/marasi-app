// Tracks keys this client is writing right now (or just wrote) so the
// matching SSE echo from the service can be ignored without a duplicate read.
//
// An SSE event can arrive before or after the HTTP write resolves, and a
// failed write or idempotent delete of a missing key may publish no event at
// all. Tickets stay alive while in flight, expire `windowMs` after `done()`
// without using timers, and are dropped immediately on `cancel()` or `clear()`.
//
// Pass `"*"` to `begin()` when the key is only known from the write's answer
// (such as uploading a rig file to the library). If an unrelated key arrived
// while the wildcard was in flight, `done(actualKey)` or `cancel()` returns
// that key so the caller can still process it.

const DEFAULT_WINDOW_MS = 2000;

export function createEchoTracker({ windowMs = DEFAULT_WINDOW_MS, now = () => Date.now() } = {}) {
  /** @type {Map<string, Array<{ expiresAt: number, consumedKey: string | null, taken: boolean }>>} */
  const pending = new Map();

  function pruneKey(key, at) {
    const list = pending.get(key);
    if (!list) return null;
    const kept = list.filter((ticket) => !ticket.taken && ticket.expiresAt >= at);
    if (kept.length === 0) {
      pending.delete(key);
      return null;
    }
    if (kept.length !== list.length) pending.set(key, kept);
    return kept;
  }

  function removeTicket(key, ticket) {
    const list = pending.get(key);
    if (!list) return;
    const idx = list.indexOf(ticket);
    if (idx >= 0) list.splice(idx, 1);
    if (list.length === 0) pending.delete(key);
  }

  function addTicket(key, ticket) {
    const list = pruneKey(key, now()) ?? [];
    list.push(ticket);
    pending.set(key, list);
  }

  return {
    /** Records an in-flight write for `key` (or `"*"` until `done(actualKey)`). */
    begin(key) {
      const ticket = { expiresAt: Infinity, consumedKey: null, taken: false };
      let currentKey = key;
      addTicket(currentKey, ticket);
      return {
        /**
         * Marks the write succeeded. For a wildcard `begin("*")`, pass
         * `actualKey` from the response; returns an array of any mismatched
         * key that the wildcard absorbed while in flight.
         */
        done(actualKey = currentKey) {
          if (ticket.taken) {
            if (currentKey === "*" && ticket.consumedKey && ticket.consumedKey !== actualKey) {
              const missed = ticket.consumedKey;
              addTicket(actualKey, { expiresAt: now() + windowMs, consumedKey: null, taken: false });
              return [missed];
            }
            return [];
          }
          if (currentKey !== actualKey) {
            removeTicket(currentKey, ticket);
            currentKey = actualKey;
            addTicket(currentKey, ticket);
          }
          ticket.expiresAt = now() + windowMs;
          return [];
        },
        /** Drops the ticket after a failed write (no event was published). */
        cancel() {
          if (ticket.taken) {
            return currentKey === "*" && ticket.consumedKey ? [ticket.consumedKey] : [];
          }
          ticket.taken = true;
          removeTicket(currentKey, ticket);
          return [];
        },
      };
    },

    /** Consumes one pending echo for `key`, returning true if suppressed. */
    take(key) {
      const at = now();
      const exact = pruneKey(key, at);
      if (exact && exact.length > 0) {
        const ticket = exact.shift();
        ticket.taken = true;
        ticket.consumedKey = key;
        if (exact.length === 0) pending.delete(key);
        return true;
      }
      const wild = pruneKey("*", at);
      if (wild && wild.length > 0) {
        const ticket = wild.shift();
        ticket.taken = true;
        ticket.consumedKey = key;
        if (wild.length === 0) pending.delete("*");
        return true;
      }
      return false;
    },

    /** Drops all tracked writes (e.g. on project or connection switch). */
    clear() {
      pending.clear();
    },
  };
}
