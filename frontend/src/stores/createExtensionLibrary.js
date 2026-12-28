// The Extension library: the packages kept on the instance machine, and the
// data removed extensions left in the open project. It works through the
// extensions store (`extensions`), whose calls carry the tokens and stop at a
// project or connection switch.
//
// Marasi announces no library change, so the library is read when a page
// shows it (`watch`, `reload`) and after each write, together with the
// project's extensions, which say whether they differ from it.
import { derived, get, writable } from "svelte/store";
import { currentSettings, hasSaved } from "../lib/extensions/keptData.js";
import { latestRequest } from "../lib/latestRequest.js";
import { isSuperseded, ServiceError, superseded } from "../lib/service/errors.js";
import { keyPath, SETTINGS_KIND, toPackage } from "./extensionsApi.js";

const LIBRARY = "/extensions/library";
const newestFirst = (a, b) => b.updatedAt.localeCompare(a.updatedAt);
const byName = (a, b) => a.name.localeCompare(b.name) || a.packageId.localeCompare(b.packageId);
// A copy that was restored and removed again can hold other data.
const copyKey = (copy) => `${copy.id} ${copy.updatedAt}`;

export function createExtensionLibrary(extensions) {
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
      const { items } = await extensions.call(null, "GET", LIBRARY);
      if (run === generation && live()) update({ loaded: true, packages: (items ?? []).map(toPackage).sort(byName) });
    } catch (err) {
      if (!isSuperseded(err)) throw err;
    }
  }
  const reload = () => read().catch((err) => console.error("Reading the extension library failed:", err));

  // Reads what the removed copies hold, each once.
  async function readKept({ kept }) {
    const run = generation;
    const unread = kept.filter((copy) => !reading.has(copyKey(copy)));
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

  // A library write, for the installed extension `id` when it is about one.
  // What it changed shows once both are read again.
  async function write(id, method, path, options) {
    const answer = await extensions.call(id, method, path, options);
    await Promise.all([reload(), extensions.reload().catch((err) => console.error("Reading the extensions again failed:", err))]);
    return answer;
  }
  async function add(id, options) {
    const added = toPackage(await write(id, "POST", LIBRARY, options));
    update({ selectedId: added.packageId });
    return added;
  }

  // The settings saved with a removed copy, `{}` for none.
  async function savedSettings(id) {
    const path = `/documents/extension/${id}`;
    const { items } = await extensions.call(id, "GET", path, { query: { kind: SETTINGS_KIND, limit: 1 } });
    const doc = items?.find((d) => d.kind === SETTINGS_KIND);
    return doc ? (await extensions.call(id, "GET", `${path}/${doc.id}`)).body : {};
  }

  const view = derived([store, extensions], ([state, { kept }]) => ({
    loaded: state.loaded,
    /** The library's packages, by name (toPackage). */
    packages: state.packages,
    /** The one picked in the dock, else the first; null with none. */
    selected: state.packages.find((p) => p.packageId === state.selectedId) ?? state.packages[0] ?? null,
    /** The removed copies that left data in the project, with what they hold as `saved`, newest first. */
    kept: kept
      .map((copy) => ({ ...copy, saved: state.saved[copyKey(copy)] }))
      .filter((copy) => hasSaved(copy.saved))
      .sort(newestFirst),
  }));

  return {
    subscribe: view.subscribe,
    /** Keeps the library and the kept data read until the returned function is called. */
    watch() {
      if (++watchers === 1) {
        reload();
        stopFollowing = extensions.subscribe(readKept);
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

    /** Saves a package file's bytes in the library, and nothing else. */
    addFile: (bytes) => add(null, { raw: bytes, contentType: "application/zip" }),
    /** Copies the package of installed extension `id` into the library. */
    addInstalled: (id) => add(id, { body: { installation_id: id } }),
    /** Removes a package from the library; projects that use it keep theirs. */
    remove: (packageId) => write(null, "DELETE", `${LIBRARY}/${packageId}`),
    setAutoInclude: (packageId, on) => write(null, "POST", `${LIBRARY}/${packageId}/auto-include`, { body: { auto_include: on } }),

    /**
     * Installs the library's package: with the data of the removed copy
     * `reattachFrom`, which Marasi always holds for approval, or over the
     * installed one with `replace`. With `project`, a path, it installs only
     * while that project is open. Resolves as extensionsStore.install does.
     */
    async install(packageId, { reattachFrom = null, replace = false, project = null } = {}) {
      if (project && get(extensions).project?.path !== project) throw superseded("installing from the library");
      const body = { package_id: packageId, ...(reattachFrom ? { reattach_from: reattachFrom } : {}), ...(replace ? { replace } : {}) };
      return extensions.change(null, "POST", "/extensions", { body });
    },

    /**
     * The removed copies of `pkg` that left data in the project, read afresh,
     * newest first, each with `settings`: the values `pkg` would run with.
     */
    async keptOf(pkg) {
      const copies = get(extensions).kept.filter((copy) => copy.packageId === pkg.packageId);
      const read = await Promise.all(
        copies.map(async (copy) => {
          const saved = await extensions.savedOf(copy.id);
          return { ...copy, saved, settings: currentSettings(pkg.manifest?.settings, saved.settings ? await savedSettings(copy.id) : {}) };
        }),
      );
      return read.filter((copy) => hasSaved(copy.saved)).sort(newestFirst);
    },
    /** Which of `pkg`'s API keys are saved, as extensionsStore's `savedKeys`. */
    savedKeys: (pkg) => extensions.savedKeysOf(pkg),
    /** Saves an API key of a package that isn't installed. */
    saveKey: (packageId, key, value) => extensions.call(null, "PUT", keyPath(packageId, key), { body: { value } }),
    /** Deletes what a removed copy left behind. The same call would uninstall one that was restored since. */
    async deleteKept(id) {
      if (!get(extensions).kept.some((copy) => copy.id === id)) {
        throw new ServiceError("deleting kept data: extension_changed: it is installed again or gone", { status: 409, code: "extension_changed", ids: [] });
      }
      await extensions.uninstall(id, { deleteData: true });
    },
  };
}
