// Page-scoped ⌘K commands registered by running rig interfaces via
// `marasi.ui.set_commands` and invoked via `marasi.ui.on_command`.
// Live-only: cleared when the interface closes, is disabled/removed, or the
// project changes.
import { writable } from "svelte/store";

export function createInterfaceCommands() {
  const { subscribe, set: write, update } = writable({});
  const listeners = new Map();

  function set(rigId, commands) {
    if (!rigId) return;
    const list = Array.isArray(commands) ? commands : [];
    update((current) => {
      if (!list.length) {
        if (!(rigId in current)) return current;
        const copy = { ...current };
        delete copy[rigId];
        return copy;
      }
      return { ...current, [rigId]: list };
    });
  }

  function clearFor(rigId) {
    if (!rigId) return;
    listeners.delete(rigId);
    set(rigId, []);
  }

  return {
    subscribe,
    set,
    clearFor,

    /** Registers `send` for `rigId`'s `ui.on_command` callbacks. */
    subscribeCommand(rigId, send) {
      if (!rigId || typeof send !== "function") return () => {};
      listeners.set(rigId, send);
      return () => {
        if (listeners.get(rigId) === send) listeners.delete(rigId);
      };
    },

    /** Invokes command `commandId` on `rigId` if it is listening. */
    invoke(rigId, commandId) {
      if (!rigId || !commandId) return;
      listeners.get(rigId)?.(commandId);
    },

    /** Drops commands and listeners for installations that are no longer enabled. */
    prune(enabledIds) {
      for (const id of [...listeners.keys()]) {
        if (!enabledIds.has(id)) listeners.delete(id);
      }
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

    /** Clears all commands and listeners (project switch). */
    clear() {
      listeners.clear();
      write({});
    },
  };
}
