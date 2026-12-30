// What the Ledger hides, by content type and by source: loading both with the project (populate, resync), saving them, the app default, and the Hidden menu's counts.
import { normalizeSources } from "../../lib/ledger/sources.js";
import { normalizeExclusion } from "../contentTypeExclusion.js";
import { sameList } from "./state.js";

/** The exclusions over the window `win`, which reads the results again after a change. */
export function createExclusion(core, api, win) {
  const { update, track } = core;
  const { reload, refresh, countNewMatches } = win;

  // Bumped on a project switch, so the old project's exclusions are dropped.
  let projectVersion = 0;
  // Settles once the project's exclusions have loaded; counts wait for it.
  let exclusionLoaded = Promise.resolve();

  // Reads the project's content types and sources into the state. Each
  // arrives on its own: one that can't be read keeps what was there and is
  // marked failed, so nothing overwrites the project's own list. Resolves to
  // whether both were read and whether either changed; null after a project
  // switch.
  async function readStored() {
    const version = projectVersion;
    const [types, sources] = await Promise.allSettled([
      Promise.all([api.getExclusion(), api.hasOwnExclusion()]),
      api.getSources(),
    ]);
    if (version !== projectVersion) return null;
    const before = core.current;
    const next = { exclusionLoaded: true, exclusionFailed: types.status === "rejected", sourcesFailed: sources.status === "rejected" };
    if (next.exclusionFailed) console.error("Loading the content-type exclusion failed:", types.reason);
    else [next.exclusion, next.ownExclusion] = [types.value[0] ?? [], types.value[1]];
    if (next.sourcesFailed) console.error("Loading the hidden sources failed:", sources.reason);
    else {
      next.sourceExclusion = sources.value.sources;
      next.ownSources = sources.value.own;
      next.sourcesSupported = sources.value.supported;
    }
    update((state) => ({ ...state, ...next }));
    return {
      ok: !next.exclusionFailed && !next.sourcesFailed,
      changed:
        !sameList(core.current.exclusion, before.exclusion) ||
        !sameList(core.current.sourceExclusion, before.sourceExclusion),
    };
  }

  // Loads the project's first page and exclusions. Each arrives on its own; a
  // failure leaves the others in place.
  async function populate() {
    exclusionLoaded = readStored();
    await Promise.all([reload(), exclusionLoaded]);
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
    await track(countNewMatches({ hidden: true }));
  }

  // Stores a new exclusion. The caller reads the results again so they
  // reflect it, which drops the pairs it hides from the selection.
  function applyExclusion(exclusion, ownExclusion) {
    update((state) => ({ ...state, exclusion, ownExclusion }));
  }

  /**
   * Loads the Hidden menu's pair counts. Counts for a project that has
   * since closed are dropped; a failure keeps the last counts.
   */
  async function loadTypeCounts() {
    const version = projectVersion;
    try {
      const result = await api.countContentTypes();
      if (version !== projectVersion) return;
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

  // Reads the results again from the top after the hidden sources changed,
  // and the menu's counts, which leave those sources out too.
  async function rereadSources() {
    if (core.current.typeCounts.loaded) track(loadTypeCounts());
    await reload();
  }

  return {
    populate,
    resync,
    reloadExclusion,
    // Settles once the project's exclusions have loaded.
    loaded: () => exclusionLoaded,

    // Gives the project its own content-type exclusion, normalised as Marasi
    // does, then reads the results again from the top so they reflect it.
    // The drawer closes when the exclusion hides its pair. Refuses to write
    // when the initial read failed so callers can't overwrite the stored list
    // with one built from `[]`.
    saveExclusion: async (types) => {
      if (core.current.exclusionFailed) throw new Error("Couldn't read hidden content types");
      const exclusion = normalizeExclusion(types);
      const before = core.current.exclusion;
      const beforeOwn = core.current.ownExclusion;
      const version = projectVersion;
      applyExclusion(exclusion, true);
      try {
        await api.setExclusion(exclusion);
      } catch (err) {
        if (version === projectVersion) applyExclusion(before, beforeOwn);
        throw err;
      }
      await reload();
    },
    // Drops the project's own exclusion so it follows the app default again.
    resetExclusion: async () => {
      await api.resetExclusion();
      const next = (await api.getExclusion()) ?? [];
      update((state) => ({ ...state, exclusion: next, ownExclusion: false, exclusionLoaded: true, exclusionFailed: false }));
      await reload();
    },
    // Gives the project its own hidden sources, and reads the results again
    // from the top as saveExclusion does. Refuses to write over a choice it
    // couldn't read.
    saveSources: async (list) => {
      if (core.current.sourcesFailed) throw new Error("Couldn't read hidden sources");
      const { sourceExclusion, ownSources } = core.current;
      const version = projectVersion;
      const next = normalizeSources(list);
      update((state) => ({ ...state, sourceExclusion: next, ownSources: true }));
      try {
        await api.setSources(next);
      } catch (err) {
        if (version === projectVersion) update((state) => ({ ...state, sourceExclusion, ownSources }));
        throw err;
      }
      await rereadSources();
    },
    // Drops the project's own hidden sources so it follows the app default
    // again. Its content types stay as they are.
    resetSources: async () => {
      const version = projectVersion;
      await api.resetSources();
      const { sources, own, supported } = await api.getSources();
      if (version !== projectVersion) return;
      update((state) => ({ ...state, sourceExclusion: sources, ownSources: own, sourcesSupported: supported, sourcesFailed: false }));
      await rereadSources();
    },
    loadTypeCounts,
    // Reads the app default exclusion into `defaultExclusion` and returns it.
    loadDefaultExclusion: async () => {
      const defaultExclusion = await api.getDefaultExclusion();
      update((state) => ({ ...state, defaultExclusion }));
      return defaultExclusion;
    },
    // Replaces the app default exclusion. A project that follows it hides
    // the new list at once.
    saveDefaultExclusion: async (types) => {
      const defaultExclusion = normalizeExclusion(types);
      const beforeDefault = core.current.defaultExclusion;
      const beforeExclusion = core.current.exclusion;
      const beforeOwn = core.current.ownExclusion;
      const version = projectVersion;
      update((state) => ({ ...state, defaultExclusion }));
      const follows = core.current.ownExclusion === false;
      if (follows) applyExclusion(defaultExclusion, false);
      try {
        await api.setDefaultExclusion(defaultExclusion);
      } catch (err) {
        update((state) => ({ ...state, defaultExclusion: beforeDefault }));
        if (follows && version === projectVersion) applyExclusion(beforeExclusion, beforeOwn);
        throw err;
      }
      if (follows) await reload();
    },
    // Reads the default hidden sources into `defaultSources` and returns them.
    loadDefaultSources: async () => {
      const defaultSources = await api.getDefaultSources();
      update((state) => ({ ...state, defaultSources }));
      return defaultSources;
    },
    // Replaces the default hidden sources. A project that follows them hides
    // the new list at once, unless its Marasi can't hide any.
    saveDefaultSources: async (list) => {
      const defaultSources = normalizeSources(list);
      const { defaultSources: beforeDefault, sourceExclusion, ownSources, sourcesFailed, sourcesSupported } = core.current;
      const version = projectVersion;
      const follows = ownSources === false && !sourcesFailed && sourcesSupported;
      update((state) => ({ ...state, defaultSources, ...(follows && { sourceExclusion: defaultSources }) }));
      try {
        await api.setDefaultSources(defaultSources);
      } catch (err) {
        update((state) => ({ ...state, defaultSources: beforeDefault }));
        if (follows && version === projectVersion) update((state) => ({ ...state, sourceExclusion }));
        throw err;
      }
      if (follows) await rereadSources();
    },

    // A project switch: the old project's exclusions are dropped.
    reset: () => {
      projectVersion++;
      exclusionLoaded = Promise.resolve();
      // The next project has its own exclusions.
      api.forgetExclusion?.();
    },
  };
}
