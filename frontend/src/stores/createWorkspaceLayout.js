// The workspace layout store factory: one writable per area of
// lib/workspaceLayout.js, each sanitized on every set, saved a moment after
// it settles (a drag sets it on every move) and loaded from the app config
// on start. Backend calls go through the injected `api` ({ get, save, reset })
// so tests run without Wails bindings.
import { derived, writable } from "svelte/store";
import { WORKSPACE_AREAS, sameArea, savedFields } from "../lib/workspaceLayout.js";

/** How long an area waits after its last change before it is saved, in ms. */
export const SAVE_DELAY_MS = 300;

export function createWorkspaceLayout(api, { areas = WORKSPACE_AREAS, delay = SAVE_DELAY_MS } = {}) {
  const pending = new Map();
  const customized = writable(new Set());
  const entries = {};

  function markCustom(id, custom) {
    customized.update((set) => {
      if (set.has(id) === custom) return set;
      const next = new Set(set);
      if (custom) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function save(id) {
    clearTimeout(pending.get(id));
    pending.delete(id);
    const entry = entries[id];
    try {
      await api.save(id, savedFields(entry.value, entry.defaults));
    } catch (error) {
      console.error(`saving the ${id} layout:`, error);
    }
  }

  function schedule(id) {
    clearTimeout(pending.get(id));
    pending.set(id, setTimeout(() => save(id), delay));
  }

  const stores = {};
  for (const [id, { defaults, sanitize }] of Object.entries(areas)) {
    const inner = writable({ ...defaults });
    const entry = { defaults, value: { ...defaults } };
    entry.apply = (raw, persist) => {
      const next = sanitize({ ...entry.value, ...raw });
      if (sameArea(next, entry.value)) return;
      entry.value = next;
      inner.set(next);
      // A subscriber may have set the area again meanwhile.
      markCustom(id, !sameArea(entry.value, defaults));
      if (persist) schedule(id);
    };
    entries[id] = entry;
    stores[id] = {
      subscribe: inner.subscribe,
      /** Sets some or all of the area's fields; the rest keep their values. */
      set: (value) => entry.apply(value, true),
      update: (fn) => entry.apply(fn(entry.value), true),
    };
  }

  /** Loads the saved layout; an area changed since keeps its change. */
  async function read() {
    let saved;
    try {
      saved = (await api.get()) ?? {};
    } catch (error) {
      console.error("reading the workspace layout, using the defaults:", error);
      return;
    }
    for (const [id, entry] of Object.entries(entries)) {
      if (pending.has(id)) continue;
      entry.apply({ ...entry.defaults, ...(saved[id] ?? {}) }, false);
    }
  }

  /** Puts every area back to its defaults and forgets the saved layout. */
  async function reset() {
    for (const [id, entry] of Object.entries(entries)) {
      clearTimeout(pending.get(id));
      pending.delete(id);
      entry.apply(entry.defaults, false);
    }
    await api.reset();
  }

  /** Saves the areas still waiting for their delay, now. */
  function flush() {
    return Promise.all([...pending.keys()].map(save));
  }

  return {
    areas: stores,
    read,
    reset,
    flush,
    /** True while every area is at its defaults. */
    isDefault: derived(customized, ($set) => $set.size === 0),
  };
}
