// A form factor's Ledger column layout (GLOSSARY: Column layout), kept in
// the app config (marasi_appconfig.yaml `ledger_column_layout`): a store
// loaded on start and saved on each set. The table sets it once a change
// is committed (a drag's end, not every frame), so saves aren't delayed.
// Backend calls go through the injected `api` ({ get, set }, each taking
// the form factor) so tests run without Wails bindings.
import { writable } from "svelte/store";
import { readLayout } from "../lib/ledger/columnLayout.js";

const NO_LAYOUT = Object.freeze({ order: [], hidden: [], shares: {} });

export function createColumnLayout(api, formFactor, initial) {
  const store = writable(initial());
  let changed = false;

  async function save(layout) {
    try {
      await api.set(formFactor, layout);
    } catch (error) {
      console.error(`saving the ${formFactor} column layout:`, error);
    }
  }

  return {
    subscribe: store.subscribe,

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
      if (!changed) store.set(readLayout(saved, initial));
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
