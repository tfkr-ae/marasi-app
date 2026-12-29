// What the interfaces opened here logged, by extension id: `{time, level,
// source, text}`, as Marasi's own lines are. Marasi doesn't get them, so they
// are on this device only, and go when the project is left.
import { writable } from "svelte/store";
import { eventBatch } from "./eventBatch.js";

/** As many lines as Marasi keeps of an extension. */
const MAX_LINES = 500;

export function createInterfaceLogs({ schedule, now = () => new Date().toISOString() } = {}) {
  const store = writable({});
  // An interface can log faster than the page can draw.
  const queue = eventBatch((lines) => {
    store.update((logs) => {
      const next = { ...logs };
      for (const { id, ...line } of lines) next[id] = [...(next[id] ?? []), line].slice(-MAX_LINES);
      return next;
    });
  }, schedule);
  return {
    subscribe: store.subscribe,
    add: (id, { level, text }) => queue({ id, time: now(), level, source: "interface", text }),
    clear() {
      queue.clear();
      store.set({});
    },
  };
}

/** Marasi's `lines` of an extension and its interface's, oldest first. */
export const withInterfaceLines = (lines, mine = []) => (mine.length ? [...lines, ...mine].sort((a, b) => Date.parse(a.time) - Date.parse(b.time)) : lines);
