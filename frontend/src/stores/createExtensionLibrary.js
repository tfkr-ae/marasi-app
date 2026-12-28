// The Extension library: the packages on the instance machine, and the
// removed copies that left saved data in the open project. It takes its api
// as an argument (extensionsApi.js), and works through the extensions store
// (`extensions`), whose `call` carries the tokens and stops at a project or
// connection switch.
//
// Marasi announces no library change, so the library is read when a page
// shows it (`watch`, `reload`) and after each write, together with the
// project's extensions, which say whether they differ from it.
import { derived, get, writable } from "svelte/store";
import { currentSettings, hasSaved } from "../lib/extensions/savedData.js";
import { latestRequest } from "../lib/latestRequest.js";
import { isSuperseded, ServiceError } from "../lib/service/errors.js";

const newestFirst = (a, b) => b.updatedAt.localeCompare(a.updatedAt);
const byName = (a, b) => a.name.localeCompare(b.name) || a.packageId.localeCompare(b.packageId);
// A copy that was restored and removed again can hold other data.
const copyKey = (copy) => `${copy.id} ${copy.updatedAt}`;

export function createExtensionLibrary(api, extensions) {
  // `saved` is what each removed copy holds, by copyKey, once read.
  const initial = () => ({ loaded: false, packages: [], selectedId: null, saved: {} });
  const store = writable(initial());
  const update = (fields) => store.update((state) => ({ ...state, ...fields }));
  let generation = 0;
  let watchers = 0;
  let stopFollowing = () => {};
  let reading = new Set();
  const latest = latestRequest();

  async function read() {
    const run = generation;
    const live = latest.start();
    try {
      const packages = await extensions.call(null, "reading the library", api.packages);
      if (run === generation && live()) update({ loaded: true, packages: packages.sort(byName) });
    } catch (err) {
      if (!isSuperseded(err)) throw err;
    }
  }
  const reload = () => read().catch((err) => console.error("Reading the extension library failed:", err));

  // Reads what the removed copies hold, each once.
  async function readSaved({ removed }) {
    const run = generation;
    const unread = removed.filter((copy) => !reading.has(copyKey(copy)));
    for (const copy of unread) reading.add(copyKey(copy));
    await Promise.all(
      unread.map(async (copy) => {
        const key = copyKey(copy);
        try {
          const saved = await extensions.savedOf(copy.id);
          if (run === generation) store.update((state) => ({ ...state, saved: { ...state.saved, [key]: saved } }));
        } catch (err) {
          if (run !== generation) return;
          reading.delete(key);
          if (!isSuperseded(err)) console.error("Reading an uninstalled extension's data failed:", err);
        }
      }),
    );
  }

  // A library write (`send`, as extensionsStore.call takes it), for the installed extension `id` when it is about one.
  // What it changed shows once both are read again.
  async function write(id, what, send, options) {
    const answer = await extensions.call(id, what, send, options);
    await Promise.all([reload(), extensions.reload().catch((err) => console.error("Reading the extensions again failed:", err))]);
    return answer;
  }
  async function add(id, from, options) {
    const added = await write(id, "adding to the library", (link, tokens) => api.addPackage(link, tokens, from), options);
    update({ selectedId: added.packageId });
    return added;
  }

  const view = derived([store, extensions], ([state, { removed }]) => ({
    loaded: state.loaded,
    /** The library's packages, by name (toPackage). */
    packages: state.packages,
    /** The one picked in the dock, else the first; null with none. */
    selected: state.packages.find((p) => p.packageId === state.selectedId) ?? state.packages[0] ?? null,
    /** The removed copies that left saved data in the project, with what they hold as `saved`, newest first. */
    copies: removed
      .map((copy) => ({ ...copy, saved: state.saved[copyKey(copy)] }))
      .filter((copy) => hasSaved(copy.saved))
      .sort(newestFirst),
  }));

  return {
    subscribe: view.subscribe,
    /** Keeps the library and the saved data read until the returned function is called. */
    watch() {
      if (++watchers === 1) {
        reload();
        stopFollowing = extensions.subscribe(readSaved);
      }
      let watching = true;
      return () => {
        if (watching && --watchers === 0) stopFollowing();
        watching = false;
      };
    },
    /** Reads the library again, such as when it is shown. */
    reload,
    resync: async () => {
      if (watchers) await read();
    },
    /** Forgets the project and its instance. */
    clear() {
      generation++;
      reading = new Set();
      store.set(initial());
    },
    select: (packageId) => update({ selectedId: packageId }),

    /** Saves a package file's bytes in the library, and nothing else. `at` is extensionsStore.bind's. */
    addFile: (bytes, { at } = {}) => add(null, { bytes }, { at }),
    /** Copies the package of installed extension `id` into the library. */
    addInstalled: (id) => add(id, { id }),
    /** Removes a package from the library; projects that use it keep theirs. */
    remove: (packageId) => write(null, "removing from the library", (link, tokens) => api.removePackage(link, tokens, packageId)),
    setAutoInclude: (packageId, on) => write(null, "changing the library", (link, tokens) => api.setAutoInclude(link, tokens, packageId, on)),

    /**
     * The package in a file's bytes, as one of `packages`, without installing
     * or saving it. Null for one Marasi can't read, whose install says why.
     */
    packageOf: (bytes) => extensions.call(null, "reading a package file", (link, tokens) => api.packageOf(link, tokens, bytes)),
    /**
     * The removed copies of `pkg` that left saved data in the project, read afresh,
     * newest first, each with `settings`: the values `pkg` would run with.
     */
    async copiesOf(pkg) {
      const copies = get(extensions).removed.filter((copy) => copy.packageId === pkg.packageId);
      const read = await Promise.all(
        copies.map(async (copy) => {
          const saved = await extensions.savedOf(copy.id);
          return { ...copy, saved, settings: currentSettings(pkg.manifest?.settings, saved.settings ? await extensions.call(copy.id, "reading saved settings", (link, tokens) => api.savedSettings(link, tokens, copy.id)) : {}) };
        }),
      );
      return read.filter((copy) => hasSaved(copy.saved)).sort(newestFirst);
    },
    /** Deletes what a removed copy left behind. The same call would uninstall one that was restored since. */
    async deleteSaved(id) {
      if (!get(extensions).removed.some((copy) => copy.id === id)) {
        throw new ServiceError("deleting saved data: extension_changed: it is installed again or gone", { status: 409, code: "extension_changed", ids: [] });
      }
      await extensions.uninstall(id, { deleteData: true });
    },
  };
}
