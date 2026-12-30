// The Extension library: the packages on the instance machine, and the
// removed copies that left saved data in the open project. It takes its api
// as an argument (extensionsApi.js), and works through the extensions store
// (`extensions`), whose `call` carries the tokens and stops at a project or
// connection switch.
//
// Marasi announces library changes with `rig.library.added`, `.updated` and
// `.removed`: while watched, each external event reads only the named package
// (or drops it on removal) and refreshes any installed rig with that package
// ID, while ignoring the echo of this client's own writes.
import { derived, get, writable } from "svelte/store";
import { currentSettings, hasSaved } from "../lib/extensions/savedData.js";
import { latestRequest } from "../lib/latestRequest.js";
import { isSuperseded, ServiceError } from "../lib/service/errors.js";
import { createEchoTracker } from "./ownWriteEcho.js";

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
  const ownWrites = createEchoTracker();
  let eventSeq = 0;
  const packageEvents = new Map();
  const pkgReads = new Map();
  const pkgReadFor = (packageId) => {
    let req = pkgReads.get(packageId);
    if (!req) {
      req = latestRequest();
      pkgReads.set(packageId, req);
    }
    return req;
  };
  const upsertPackage = (pkg) =>
    store.update((state) => ({
      ...state,
      packages: [...state.packages.filter((p) => p.packageId !== pkg.packageId), pkg].sort(byName),
    }));
  const removePackageLocally = (packageId) =>
    store.update((state) => ({
      ...state,
      packages: state.packages.filter((p) => p.packageId !== packageId),
    }));

  async function read() {
    const run = generation;
    const live = latest.start();
    const since = eventSeq;
    try {
      const packages = await extensions.call(null, "reading the library", api.packages);
      if (run !== generation || !live()) return;
      let merged = packages;
      for (const [packageId, entry] of packageEvents) {
        if (entry.at <= since) continue;
        merged = merged.filter((p) => p.packageId !== packageId);
        if (entry.pkg) merged.push(entry.pkg);
      }
      update({ loaded: true, packages: merged.sort(byName) });
    } catch (err) {
      if (!isSuperseded(err)) throw err;
    }
  }
  const reload = () => read().catch((err) => console.error("Reading the extension library failed:", err));

  async function readPackage(packageId) {
    const run = generation;
    const live = pkgReadFor(packageId).start();
    try {
      const pkg = await extensions.call(null, "reading a library package", (link, tokens) => api.package(link, tokens, packageId));
      if (run !== generation || !live()) return;
      packageEvents.set(packageId, { at: ++eventSeq, pkg });
      if (pkg) upsertPackage(pkg);
      else removePackageLocally(packageId);
    } catch (err) {
      if (!isSuperseded(err)) console.error("Reading a library package failed:", err);
    }
  }

  function applyLibraryChange(packageId) {
    const tasks = [extensions.refreshPackage(packageId)];
    if (watchers > 0) tasks.push(readPackage(packageId));
    return Promise.all(tasks);
  }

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

  async function add(id, from, options) {
    const knownPkgId = id ? get(extensions).installed.find((e) => e.id === id)?.packageId ?? "*" : "*";
    const echo = ownWrites.begin(knownPkgId);
    let added;
    try {
      added = await extensions.call(id, "adding to the library", (link, tokens) => api.addPackage(link, tokens, from), options);
    } catch (err) {
      for (const missed of echo.cancel()) applyLibraryChange(missed);
      throw err;
    }
    const missed = echo.done(added.packageId);
    pkgReadFor(added.packageId).start();
    packageEvents.set(added.packageId, { at: ++eventSeq, pkg: added });
    upsertPackage(added);
    update({ selectedId: added.packageId });
    await extensions.refreshPackage(added.packageId);
    for (const pkgId of missed) applyLibraryChange(pkgId);
    return added;
  }

  async function remove(packageId) {
    const echo = ownWrites.begin(packageId);
    let answer;
    try {
      answer = await extensions.call(null, "removing from the library", (link, tokens) => api.removePackage(link, tokens, packageId));
      echo.done();
    } catch (err) {
      echo.cancel();
      throw err;
    }
    pkgReadFor(packageId).start();
    packageEvents.set(packageId, { at: ++eventSeq, pkg: null });
    removePackageLocally(packageId);
    await extensions.refreshPackage(packageId);
    return answer;
  }

  async function setAutoInclude(packageId, on) {
    const echo = ownWrites.begin(packageId);
    let updated;
    try {
      updated = await extensions.call(null, "changing the library", (link, tokens) => api.setAutoInclude(link, tokens, packageId, on));
      echo.done();
    } catch (err) {
      echo.cancel();
      throw err;
    }
    pkgReadFor(packageId).start();
    if (updated) {
      packageEvents.set(packageId, { at: ++eventSeq, pkg: updated });
      upsertPackage(updated);
    } else {
      store.update((state) => ({
        ...state,
        packages: state.packages.map((p) => (p.packageId === packageId ? { ...p, autoInclude: on } : p)),
      }));
    }
    return updated;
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
      ownWrites.clear();
      packageEvents.clear();
      pkgReads.clear();
      reading = new Set();
      store.set(initial());
    },
    select: (packageId) => update({ selectedId: packageId }),

    /** Saves a package file's bytes in the library, and nothing else. `at` is extensionsStore.bind's. */
    addFile: (bytes, { at } = {}) => add(null, { bytes }, { at }),
    /** Copies the package of installed extension `id` into the library. */
    addInstalled: (id) => add(id, { id }),
    /** Removes a package from the library; projects that use it keep theirs. */
    remove,
    setAutoInclude,

    /** rig.library.added / rig.library.updated: reads only the named package and refreshes any installed rig with it. */
    onLibraryChanged({ package_id } = {}) {
      if (!package_id || ownWrites.take(package_id)) return;
      return applyLibraryChange(package_id);
    },
    /** rig.library.removed: drops the named package and refreshes any installed rig with it. */
    onLibraryRemoved({ package_id } = {}) {
      if (!package_id || ownWrites.take(package_id)) return;
      pkgReadFor(package_id).start();
      packageEvents.set(package_id, { at: ++eventSeq, pkg: null });
      if (watchers > 0) removePackageLocally(package_id);
      return extensions.refreshPackage(package_id);
    },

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
        throw new ServiceError("deleting saved data: rig_changed: it is installed again or gone", { status: 409, code: "rig_changed", ids: [] });
      }
      await extensions.uninstall(id, { deleteData: true });
    },
  };
}
