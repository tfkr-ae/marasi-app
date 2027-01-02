// Lightweight live-only rail badge state keyed by rig installation ID.
// Fed by both `rig.event` ("badge") from Lua and `marasi.ui.set_badge` from JS.
// Never fetched or replayed from the server on reconnect (live-only).
import { writable } from "svelte/store";
import { normalizeBadge } from "../lib/extensions/interface/badge.js";

export function createInterfaceBadges() {
  const { subscribe, set: write, update } = writable({});

  function set(id, payload) {
    if (!id) return;
    const next = normalizeBadge(payload);
    update((current) => {
      const prev = current[id];
      if (!next) {
        if (!(id in current)) return current;
        const copy = { ...current };
        delete copy[id];
        return copy;
      }
      if (prev && prev.count === next.count && prev.dot === next.dot && prev.tone === next.tone) {
        return current;
      }
      return { ...current, [id]: next };
    });
  }

  return {
    subscribe,
    set,

    /** Handles `rig.event` messages; only the reserved `badge` event is applied. */
    onEvent({ id, event, payload } = {}) {
      if (event !== "badge" || !id) return;
      set(id, payload);
    },

    /** Clears one installation's badge. */
    clearFor(id) {
      if (!id) return;
      set(id, null);
    },

    /** Drops badges for installations that are no longer enabled (disabled or uninstalled). */
    prune(enabledIds) {
      update((current) => {
        const keys = Object.keys(current);
        if (keys.every((id) => enabledIds.has(id))) return current;
        const copy = {};
        for (const id of keys) {
          if (enabledIds.has(id)) copy[id] = current[id];
        }
        return copy;
      });
    },

    /** Clears all badges (project switch). */
    clear() {
      write({});
    },
  };
}
