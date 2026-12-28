// The Service log drawer's data: the service's own messages, oldest first.
// It reads through the injected `api` (serviceLogApi.js over the service
// client; tests pass a fake client):
//
//   logs() -> [log], oldest first, in toLog's fields
//   pairNumber(id) -> the pair's number, or null when it's gone
//
// serviceLogStore.js routes log.added batches to onLogs.
import { writable } from "svelte/store";
import { toLog } from "./serviceLogApi.js";

const MAX_LOGS = 2000;
const empty = () => ({ logs: [] });

export function createServiceLogStore(api) {
  let current = empty();
  const store = writable(current);
  const seenIDs = new Set();
  // Each populate counts; an older one's answers, or a cleared one's, are dropped.
  let generation = 0;

  function set(next) {
    current = next;
    store.set(next);
  }

  /** Reads the log. Also the store's resync. A failure keeps it as it was. */
  async function populate() {
    const run = ++generation;
    try {
      const logs = await api.logs();
      if (run !== generation) return;
      seenIDs.clear();
      for (const l of logs) seenIDs.add(l.ID);
      set({ ...current, logs });
    } catch (err) {
      console.error("Reading the Service log failed:", err);
    }
  }

  /** A batch of log.added events, applied in a single store update. */
  function onLogs(events) {
    if (!events?.length) return;
    let added = null;
    for (const event of events) {
      const log = toLog(event);
      if (seenIDs.has(log.ID)) continue;
      seenIDs.add(log.ID);
      if (!added) added = [];
      added.push(log);
    }
    if (!added) return;
    let logs = current.logs.concat(added);
    if (logs.length > MAX_LOGS) {
      const dropped = logs.length - MAX_LOGS;
      for (let i = 0; i < dropped; i++) seenIDs.delete(logs[i].ID);
      logs = logs.slice(dropped);
    }
    set({ ...current, logs });
  }

  return {
    subscribe: store.subscribe,
    populate,
    resync: populate,
    clear() {
      generation++;
      seenIDs.clear();
      set(empty());
    },
    onLogs,
    /** The number of the pair `id`, or null when the project no longer holds it. */
    pairNumber: (id) => api.pairNumber(id).catch(() => null),
  };
}
