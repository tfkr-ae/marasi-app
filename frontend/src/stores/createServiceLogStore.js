// The Service log drawer's data: the service's own messages, oldest first,
// and the extensions' names its lines carry. It reads through the injected
// `api` (serviceLogApi.js over the service client; tests pass a fake client):
//
//   logs() -> [log], oldest first, in toLog's fields
//   extensionNames() -> {id: name}
//   pairNumber(id) -> the pair's number, or null when it's gone
//
// serviceLogStore.js routes log.added to onLog. A part that fails to read
// stays as it was and the other loads.
import { writable } from "svelte/store";
import { toLog } from "./serviceLogApi.js";

const MAX_LOGS = 2000;
const empty = () => ({ logs: [], extensionNames: {} });

export function createServiceLogStore(api) {
  let current = empty();
  const store = writable(current);
  const seenIDs = new Set();
  // Each populate counts; an older one's answers, or a cleared one's, are dropped.
  let generation = 0;

  function set(next) {
    if (next === current) return;
    current = next;
    store.set(next);
  }

  async function read(part, run, load) {
    try {
      const value = await load();
      if (run !== generation) return;
      if (part === "logs") {
        const list = value.length > MAX_LOGS ? value.slice(-MAX_LOGS) : value;
        seenIDs.clear();
        for (const l of list) seenIDs.add(l.ID);
        set({ ...current, logs: list });
      } else {
        set({ ...current, [part]: value });
      }
    } catch (err) {
      console.error(`Reading the Service log's ${part} failed:`, err);
    }
  }

  /** Reads the log and the extensions' names. Also the store's resync. */
  async function populate() {
    const run = ++generation;
    await Promise.all([read("logs", run, api.logs), read("extensionNames", run, api.extensionNames)]);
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
    /** A log.added event. */
    onLog(event) {
      onLogs([event]);
    },
    onLogs,
    /** The number of the pair `id`, or null when the project no longer holds it. */
    pairNumber: (id) => api.pairNumber(id).catch(() => null),
  };
}
