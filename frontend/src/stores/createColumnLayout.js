// A form factor's Ledger column layout (GLOSSARY: Column layout), kept in
// the app config (marasi_appconfig.yaml `ledger_column_layout`): a store
// loaded on start and saved on each set. The table sets it once a change
// is committed (a drag's end, not every frame), so saves aren't delayed.
// Saves go one at a time and a layout replaced before it is sent is
// skipped, so the last layout set is the one kept (a drag, then Undo).
// Backend calls go through the injected `api` ({ get, set }, each taking
// the form factor) so tests run without Wails bindings. `columns` is the
// form factor's columns (columnLayout.js), which the table also reads.
import { writable } from "svelte/store";
import { COLUMNS, readLayout } from "../lib/ledger/columnLayout.js";

const NO_LAYOUT = Object.freeze({ order: [], hidden: [], shares: {} });

export function createColumnLayout(api, formFactor, initial, columns = COLUMNS) {
  const store = writable(initial());
  let changed = false;
  // The layout waiting to be sent, and the save running now.
  let next = null;
  let saving = null;

  async function flush() {
    while (next) {
      const layout = next;
      next = null;
      try {
        await api.set(formFactor, layout);
      } catch (error) {
        console.error(`saving the ${formFactor} column layout:`, error);
      }
    }
    saving = null;
  }

  function save(layout) {
    next = layout;
    saving ??= flush();
    return saving;
  }

  return {
    subscribe: store.subscribe,
    columns,

    /** Loads the saved layout; a layout set since start keeps its change. */
    async read() {
      let saved;
      try {
        saved = await api.get(formFactor);
      } catch (error) {
        console.error(
          `reading the ${formFactor} column layout, using the default:`,
          error,
        );
        return;
      }
      if (!changed) store.set(readLayout(saved, initial, columns));
    },

    /** Sets the layout and saves it. */
    async set(layout) {
      changed = true;
      store.set(layout);
      await save(layout);
    },

    /** Goes back to the default layout and forgets the saved one. */
    async reset() {
      changed = true;
      store.set(initial());
      await save(NO_LAYOUT);
    },
  };
}
