// Delivering `open: { type: "interface", focus }` values to rig interfaces.
// When an interface is already mounted and listening (`marasi.ui.on_focus`),
// `deliver` pushes immediately; on a cold open, the latest focus per
// installation ID is buffered until the interface subscribes.

export function createInterfaceFocus() {
  const listeners = new Map();
  const pending = new Map();

  return {
    /** Delivers `focus` to `id` now, or buffers it as the latest until it subscribes. */
    deliver(id, focus) {
      if (!id || typeof focus !== "string" || !focus.trim()) return;
      const send = listeners.get(id);
      if (send) {
        pending.delete(id);
        send(focus);
      } else {
        pending.set(id, focus);
      }
    },

    /** Registers `send` for `id`, flushing any buffered focus immediately. */
    subscribe(id, send) {
      listeners.set(id, send);
      if (pending.has(id)) {
        const value = pending.get(id);
        pending.delete(id);
        send(value);
      }
      return () => {
        if (listeners.get(id) === send) listeners.delete(id);
      };
    },

    /** Drops buffered focus for installations that are no longer enabled. */
    prune(enabledIds) {
      for (const id of [...pending.keys()]) {
        if (!enabledIds.has(id)) pending.delete(id);
      }
    },

    /** Drops any buffered focus for one installation. */
    clearFor(id) {
      pending.delete(id);
    },

    /** Clears all buffered focuses and listeners (project switch). */
    clear() {
      pending.clear();
      listeners.clear();
    },
  };
}
