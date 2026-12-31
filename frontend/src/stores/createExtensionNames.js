// extensionNamesStore.js's logic, over the service client. A removed
// extension keeps its name here, since its log lines stay.
import { writable } from "svelte/store";

export function createExtensionNames(client) {
  const names = writable(new Map());
  // Bumped by clear, so a read a project switch superseded drops its answer.
  let generation = 0;
  return {
    subscribe: names.subscribe,
    /** Reads the names. A failure leaves the lines and rules unnamed. */
    async load() {
      const run = generation;
      try {
        const list = await client.get("/rigs");
        if (run === generation) names.set(new Map((list.items ?? []).map(({ id, name }) => [id, name])));
      } catch (err) {
        console.error("Reading the extensions' names failed:", err);
      }
    },
    /** Hydrates the names directly from a GET /project/bootstrap `rigs` snapshot. */
    hydrate(list) {
      if (!list) return this.load();
      generation++;
      names.set(new Map((list.items ?? []).map(({ id, name }) => [id, name])));
    },
    clear() {
      generation++;
      names.set(new Map());
    },
    /** extension.added and extension.updated: an extension's summary. */
    onChanged: ({ id, name }) => names.update((all) => new Map(all).set(id, name)),
  };
}
