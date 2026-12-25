// Synchronous edit flusher for debounced extension UI inputs (Input, TextArea,
// Editor) so pressing an extension button, invoking a menu action, or leaving
// the page never drops the researcher's last edit.
export function createEditFlusher() {
  const byName = new Map();
  return {
    register(name, fn) {
      if (!name || typeof fn !== "function") return () => {};
      let set = byName.get(name);
      if (!set) {
        set = new Set();
        byName.set(name, set);
      }
      set.add(fn);
      return () => {
        set.delete(fn);
        if (set.size === 0) byName.delete(name);
      };
    },
    flush(name) {
      const set = byName.get(name);
      if (!set) return;
      for (const fn of [...set]) fn();
    },
  };
}

export const extensionEdits = createEditFlusher();
