// The instance machine's size and storage limits, as Settings → Limits shows
// and changes them: GET and PUT /service/settings, whose answers and
// service.settings.updated event all carry the same whole snapshot
// { configured, effective, defaults }. `client` is the service client, so
// tests run against a fake one.
import { writable } from "svelte/store";
import { limitUpdate } from "../lib/machineLimits.js";

// status: "loading" | "ready" | "unsupported" (a Marasi without the route) | "error"
const initial = () => ({ status: "loading", settings: null });

export function createMachineSettingsStore(client) {
  const store = writable(initial());
  // How many Settings → Limits sections are open, which a switch reads for.
  let open = 0;
  // Bumped by each event, read and clear. Marasi sends events in the order it
  // saved, so an answer that one overtook is older and is dropped.
  let version = 0;

  const show = (settings) => store.set({ status: "ready", settings });

  async function load() {
    const mine = ++version;
    try {
      const settings = await client.get("/service/settings");
      if (mine === version) show(settings);
    } catch (err) {
      if (mine !== version) return;
      // A failed reread keeps the limits already shown.
      const status = err?.status === 404 ? "unsupported" : "error";
      store.update((state) => (state.settings && status === "error" ? state : { status, settings: null }));
    }
  }

  return {
    subscribe: store.subscribe,
    load,

    /** Settings → Limits opened: reads, and again after a switch until close. */
    open() {
      open++;
      return load();
    },
    close() {
      open = Math.max(0, open - 1);
    },
    reload: () => (open ? load() : Promise.resolve()),

    /** Forgets the last service's limits and drops reads under way. */
    clear() {
      version++;
      store.set(initial());
    },

    /** service.settings.updated: any client changed a limit. */
    onUpdated(settings) {
      version++;
      show(settings);
    },

    /** Saves one limit by its key; 0 restores its default. */
    async save(key, value) {
      const mine = version;
      const settings = await (client.bind?.() ?? client).put("/service/settings", limitUpdate(key, value));
      if (mine === version) show(settings);
    },
  };
}
