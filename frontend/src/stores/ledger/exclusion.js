// What the project hides from the Ledger, by content type and by source: loading both settings with the project (populate, resync), saving them, the app defaults, and the Hidden menu's counts. What the rows left out is results.excluded (window.js).
import { normalizeSources, SOURCES } from "../../lib/ledger/sources.js";
import { normalizeExclusion } from "../contentTypeExclusion.js";
import { sameList } from "./state.js";

/** The exclusions over the window `win`, which reads the results again after a change. */
export function createExclusion(core, api, win) {
  const { update, track } = core;
  const { reload, refresh, countNewMatches } = win;

  // Bumped on a project switch, so the old project's exclusions are dropped.
  let projectVersion = 0;
  // Numbers the reads of the menu's counts, and the one the menu shows.
  let typeReads = 0;
  let typeReadShown = 0;

  // The two lists, which are stored, saved and reset apart: the state's
  // fields for each, and its calls. `read` resolves to those fields.
  const types = {
    name: "hidden content types",
    fields: { list: "exclusion", own: "ownExclusion", failed: "exclusionFailed", byDefault: "defaultExclusion" },
    normalize: normalizeExclusion,
    canHide: () => true,
    read: async () => {
      const [exclusion, ownExclusion] = await Promise.all([api.getExclusion(), api.hasOwnExclusion()]);
      return { exclusion: exclusion ?? [], ownExclusion };
    },
    set: (list) => api.setExclusion(list),
    reset: () => api.resetExclusion(),
    getDefault: () => api.getDefaultExclusion(),
    setDefault: (list) => api.setDefaultExclusion(list),
    reread: reload,
  };
  const sources = {
    name: "hidden sources",
    fields: { list: "sourceExclusion", own: "ownSources", failed: "sourcesFailed", byDefault: "defaultSources" },
    normalize: (values) => {
      const normalized = normalizeSources(values);
      const allowed = core.current.supportedSources;
      return allowed ? normalized.filter((id) => allowed.includes(id)) : normalized;
    },
    normalizeDefault: normalizeSources,
    canHide: () => core.current.sourcesSupported,
    read: async () => {
      const read = await api.getSources();
      return {
        sourceExclusion: read.sources,
        ownSources: read.own,
        sourcesSupported: read.supported,
        supportedSources: read.supportedSources ?? (read.supported ? SOURCES.map(({ id }) => id) : []),
      };
    },
    set: (list) => api.setSources(list),
    reset: () => api.resetSources(),
    getDefault: () => api.getDefaultSources(),
    setDefault: (list) => api.setDefaultSources(list),
    // The menu's counts leave the hidden sources out too.
    reread: () => {
      if (core.current.typeCounts.loaded) track(loadTypeCounts());
      return reload();
    },
  };

  // Reads both lists into the state, together once both have settled. One
  // that can't be read keeps what was there and is marked failed, so nothing
  // overwrites the project's own list. Resolves to whether both were read and
  // whether either changed; null after a project switch.
  async function readStored() {
    const version = projectVersion;
    const read = await Promise.allSettled([types.read(), sources.read()]);
    if (version !== projectVersion) return null;
    const before = core.current;
    const next = { exclusionLoaded: true };
    [types, sources].forEach(({ name, fields }, i) => {
      const { status, value, reason } = read[i];
      next[fields.failed] = status === "rejected";
      if (reason) console.error(`Loading the ${name} failed:`, reason);
      else Object.assign(next, value);
    });
    update((state) => ({ ...state, ...next }));
    return {
      ok: !next.exclusionFailed && !next.sourcesFailed,
      changed:
        !sameList(core.current.exclusion, before.exclusion) ||
        !sameList(core.current.sourceExclusion, before.sourceExclusion),
    };
  }

  // Loads the project's first page and exclusions. The rows wait for the
  // exclusions, which every read passes, so when those can't be read the rows
  // can't be either.
  async function populate() {
    await Promise.all([reload(), readStored()]);
  }

  // After a page was read, both lists can be: reads one that failed before
  // into the state again, so the menu shows what the rows left out.
  function retryFailed() {
    if (core.current.exclusionFailed || core.current.sourcesFailed) track(readStored());
  }

  /**
   * Brings the Ledger up to date after a stream reset (expired or invalid), in
   * place: the project's exclusions are read again (another client may have
   * changed them), the rows are read again where they are, as after a bulk
   * change, and the matches captured meanwhile are counted. The scroll,
   * selection, drawer, query and sort stay. A changed exclusion reads the
   * results again from the top instead, as saving one does.
   */
  async function resync() {
    api.forgetExclusion?.();
    const read = await readStored();
    if (!read) return;
    if (core.current.typeCounts.loaded) track(loadTypeCounts());
    if (read.changed) {
      await reload();
      return;
    }
    await refresh();
    await track(countNewMatches());
  }

  /**
   * Loads the Hidden menu's pair counts. Counts for a project that has
   * since closed are dropped, as are those a later read overtook; a failure
   * keeps the last counts.
   */
  async function loadTypeCounts() {
    const version = projectVersion;
    const asked = ++typeReads;
    try {
      const result = await api.countContentTypes();
      if (version !== projectVersion || asked < typeReadShown) return;
      typeReadShown = asked;
      update((state) => ({
        ...state,
        typeCounts: {
          counts: result?.Counts ?? [],
          sources: result?.Sources ?? {},
          complete: result?.Complete?.sitemap ?? true,
          loaded: true,
        },
      }));
    } catch (err) {
      console.error("Counting content types failed:", err);
    }
  }

  /**
   * Retries reading the project's exclusions after a read failed, and reads
   * the results again when that changes them. Resolves to whether both were
   * read.
   */
  async function reloadExclusion() {
    api.forgetExclusion?.();
    const read = await readStored();
    if (read && (read.changed || core.current.results.failed)) track(reload());
    return read?.ok ?? false;
  }

  // Gives the project its own list, normalised as Marasi does, then reads the
  // results again from the top so they reflect it, which drops the pairs it
  // hides from the selection. Refuses to write over a list it couldn't read,
  // which one built from the fallback would replace.
  async function save({ name, fields, normalize, set, reread }, values) {
    const { [fields.failed]: failed, [fields.list]: list, [fields.own]: own } = core.current;
    if (failed) throw new Error(`Couldn't read ${name}`);
    const version = projectVersion;
    const next = normalize(values);
    update((state) => ({ ...state, [fields.list]: next, [fields.own]: true }));
    try {
      await set(next);
    } catch (err) {
      if (version === projectVersion) update((state) => ({ ...state, [fields.list]: list, [fields.own]: own }));
      throw err;
    }
    if (version === projectVersion) await reread();
  }

  // Drops the project's own list so it follows the app default again. The
  // other list stays as it is.
  async function reset({ fields, read, reset, reread }) {
    const version = projectVersion;
    await reset();
    const next = await read();
    if (version !== projectVersion) return;
    update((state) => ({ ...state, ...next, [fields.failed]: false }));
    await reread();
  }

  // Reads the app default into the state and returns it.
  async function loadDefault({ fields, getDefault }) {
    const list = await getDefault();
    update((state) => ({ ...state, [fields.byDefault]: list }));
    return list;
  }

  // Replaces the app default. A project that follows it hides the new list at
  // once, unless its Marasi can't.
  async function saveDefault({ fields, normalize, normalizeDefault = normalize, canHide, setDefault, reread }, values) {
    const next = normalizeDefault(values);
    const effectiveNext = normalize(next);
    const { [fields.byDefault]: byDefault, [fields.list]: list, [fields.own]: own, [fields.failed]: failed } = core.current;
    const version = projectVersion;
    const follows = own === false && !failed && canHide();
    update((state) => ({ ...state, [fields.byDefault]: next, ...(follows && { [fields.list]: effectiveNext }) }));
    try {
      await setDefault(next);
    } catch (err) {
      update((state) => ({ ...state, [fields.byDefault]: byDefault }));
      if (follows && version === projectVersion) update((state) => ({ ...state, [fields.list]: list }));
      throw err;
    }
    if (follows && version === projectVersion) await reread();
  }

  // Rereads only the changed exclusion list after another client edits its
  // client setting, and reloads the rows when the effective list changed.
  async function reloadOne(which) {
    const target = which === "sources" ? sources : types;
    if (which === "sources") api.invalidateSources?.();
    else api.invalidateExclusion?.();
    const version = projectVersion;
    const before = core.current[target.fields.list];
    try {
      const next = await target.read();
      if (version !== projectVersion) return;
      update((state) => ({ ...state, ...next, [target.fields.failed]: false }));
      if (!sameList(core.current[target.fields.list], before)) await target.reread();
    } catch (err) {
      if (version === projectVersion) console.error(`Loading the ${target.name} failed:`, err);
    }
  }

  return {
    populate,
    resync,
    reloadExclusion,
    reloadOne,
    retryFailed,
    loadTypeCounts,

    saveExclusion: (values) => save(types, values),
    resetExclusion: () => reset(types),
    loadDefaultExclusion: () => loadDefault(types),
    saveDefaultExclusion: (values) => saveDefault(types, values),

    saveSources: (values) => save(sources, values),
    resetSources: () => reset(sources),
    loadDefaultSources: () => loadDefault(sources),
    saveDefaultSources: (values) => saveDefault(sources, values),

    // A project switch: the old project's exclusions are dropped.
    reset: () => {
      projectVersion++;
      // The next project has its own exclusions.
      api.forgetExclusion?.();
    },
  };
}
