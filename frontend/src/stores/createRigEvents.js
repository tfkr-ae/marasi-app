// Live `rig.event` payloads emitted by running rigs, buffered per rig id for
// Workshop's Unified Console. Events are live-only on the SSE stream and are
// cleared when the project changes.
import { writable } from "svelte/store";
import { eventBatch } from "./eventBatch.js";

/** As many live rig events kept per rig as Marasi keeps log lines. */
const DEFAULT_MAX_EVENTS = 500;

export function createRigEvents({
  schedule,
  now = () => new Date().toISOString(),
  maxEvents = DEFAULT_MAX_EVENTS,
} = {}) {
  const store = writable({});
  let nextSeq = 1;

  const queue = eventBatch((items) => {
    store.update((byRig) => {
      const next = { ...byRig };
      for (const { id, ...entry } of items) {
        next[id] = [...(next[id] ?? []), entry].slice(-maxEvents);
      }
      return next;
    });
  }, schedule);

  return {
    subscribe: store.subscribe,
    onEvent(raw) {
      if (!raw?.id || !raw?.event) return;
      queue({
        id: raw.id,
        seq: nextSeq++,
        time: typeof raw.time === "string" && raw.time ? raw.time : now(),
        event: String(raw.event),
        payload: raw.payload,
      });
    },
    clearRig(id) {
      if (!id) return;
      store.update((byRig) => {
        if (!Object.hasOwn(byRig, id)) return byRig;
        const next = { ...byRig };
        delete next[id];
        return next;
      });
    },
    clear() {
      queue.clear();
      store.set({});
    },
  };
}
