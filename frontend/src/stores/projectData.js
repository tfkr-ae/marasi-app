// The stores that hold the service's project data, each registered once from
// its own `xStore.js`, so adding a store touches no shared list:
//
//   projectData.register("home", {
//     signal: loadSignals.logs,  // the opening screen's part (optional)
//     clear: homeStore.clear,    // forget the last project (optional)
//     load: homeStore.populate,  // read everything afresh
//     resync: homeStore.resync,  // optional; defaults to load
//   });
//
// load() runs after a switch, or a reconnect that found another project or a
// restarted service: every store clears, then every store loads at once;
// the pages remount.
// resync() runs when a reconnect to the same project can't replay the missed
// events (a stream reset; an ordinary drop resumes instead): every store reloads
// server data in place and keeps what only the app holds (drafts,
// selection, scroll, an open drawer); nothing clears, nothing remounts.
// A store that holds nothing local can leave resync out.

// `load()` as a promise, so a load that throws before its first await
// rejects like one that fails later.
function started(load) {
  try {
    return Promise.resolve(load());
  } catch (error) {
    return Promise.reject(error);
  }
}

export function createProjectData() {
  const entries = new Map();
  // Bumped on every clear() and load(), so a late deferred load from an
  // earlier project never marks the new project as loaded.
  let generation = 0;

  function clearEntry(entry) {
    entry.loaded = false;
    entry.loading = null;
    entry.clear();
  }

  function ensureEntry(entry) {
    if (entry.loaded) return Promise.resolve();
    if (entry.loading && entry.loadingGen === generation) return entry.loading;
    const gen = generation;
    const run = entry.deferredLoad ?? entry.load;
    const work = started(run).then(
      () => {
        if (gen === generation) entry.loaded = true;
      },
      (err) => {
        throw err;
      },
    ).finally(() => {
      if (entry.loading === work) entry.loading = null;
    });
    entry.loading = work;
    entry.loadingGen = gen;
    return work;
  }

  return {
    /** Registers the store `name`, replacing one registered before. */
    register(
      name,
      { signal = null, clear = () => {}, hydrate = null, load, deferredLoad = null, resync = load, defer = false },
    ) {
      entries.set(name, {
        name,
        signal,
        clear,
        hydrate,
        load,
        deferredLoad,
        resync,
        defer,
        loaded: false,
        loading: null,
        loadingGen: 0,
      });
    },

    /** Captures the current project load generation so async callers can drop stale continuations. */
    bind() {
      const gen = generation;
      return { live: () => gen === generation };
    },

    /** Whether store `name` has finished its full load for the current project. */
    isLoaded(name) {
      return Boolean(entries.get(name)?.loaded);
    },

    /**
     * Loads deferred store `name` on demand, deduplicating concurrent callers.
     * No-op once loaded for the current project or for an unknown name.
     */
    ensureLoaded(name) {
      const entry = entries.get(name);
      if (!entry) return Promise.resolve();
      return ensureEntry(entry);
    },

    /**
     * Loads every `defer: "background"` store that has not loaded yet, while
     * `live()` stays true. Errors are logged and do not reject.
     */
    async loadBackground(live = () => true) {
      if (!live()) return;
      const bg = [...entries.values()].filter((entry) => entry.defer === "background" && !entry.loaded);
      const tasks = [];
      for (const entry of bg) {
        if (!live()) return;
        tasks.push(
          ensureEntry(entry).catch((err) => {
            if (live()) console.error(`Loading ${entry.name} failed:`, err);
          }),
        );
      }
      await Promise.allSettled(tasks);
    },

    /** Clears every store, as when leaving a connection. */
    clear() {
      generation++;
      for (const entry of entries.values()) clearEntry(entry);
    },

    /**
     * Clears every store, then runs every store's load at once. When `bootstrap`
     * is supplied (from GET /project/bootstrap), hydrated stores populate from
     * it directly without extra HTTP calls and `defer` stores are skipped until
     * `loadBackground()` or `ensureLoaded(name)`. Without `bootstrap` (404
     * fallback on older services), every store runs its full granular `load()`.
     * The opening screen's part is the earliest store still loading: `part(signal)`
     * is reported, in registration order, for each store once every store before
     * it has settled. Stops before the clear and before each store starts once
     * `live()` is false (a newer load superseded this one), and then reports
     * nothing more. One store's failure stops none of the others: once all have
     * settled, each failure is logged and the load rejects with the first, in
     * registration order (a superseded load resolves instead).
     */
    async load(part = () => {}, live = () => true, { bootstrap = null } = {}) {
      if (!live()) return;
      const gen = ++generation;
      const list = [...entries.values()];
      for (const entry of list) clearEntry(entry);
      const active = bootstrap ? list.filter((entry) => !entry.defer || entry.hydrate) : list;
      const settled = active.map(() => false);
      let next = 0;
      // Moves the screen past every store that settled, up to the first
      // still loading, reporting each part on the way.
      const advance = () => {
        while (next < active.length && live()) {
          const entry = active[next];
          if (entry.signal) part(entry.signal);
          if (!settled[next]) return;
          next++;
        }
      };
      const loads = [];
      for (const [i, entry] of active.entries()) {
        if (!live()) return;
        const run =
          bootstrap && entry.hydrate
            ? () => entry.hydrate(bootstrap, { resync: false })
            : entry.load;
        const marksLoaded = !bootstrap || !entry.defer;
        const loading = started(run).then(() => {
          if (marksLoaded && gen === generation) entry.loaded = true;
        });
        loads.push(loading);
        loading.finally(() => {
          settled[i] = true;
          if (i === next) {
            next++;
            advance();
          }
        }).catch(() => {});
      }
      advance();
      const results = await Promise.allSettled(loads);
      if (!live()) return;
      const failures = results.flatMap((result, i) => {
        if (result.status === "fulfilled") return [];
        console.error(`Loading ${active[i].name} failed:`, result.reason);
        return [result.reason];
      });
      if (failures.length) throw failures[0];
    },

    /**
     * Runs every store's resync at once. When `bootstrap` is supplied, hydrated
     * stores update in place from it and unvisited deferred stores are skipped
     * (except background stores, which catch up in place if already loaded).
     * Resolves, once all have settled, to the failures, `[{name, error}]`;
     * each is logged, and the rest carry on.
     */
    async resync({ bootstrap = null } = {}) {
      const list = [...entries.values()];
      const active = bootstrap
        ? list.filter((entry) => !entry.defer || entry.hydrate || entry.loaded)
        : list;
      const results = await Promise.allSettled(
        active.map((entry) => {
          if (!bootstrap) return started(entry.resync);
          if (entry.hydrate && (!entry.defer || !entry.loaded)) {
            return started(() => entry.hydrate(bootstrap, { resync: true }));
          }
          return started(() => entry.resync(bootstrap));
        }),
      );
      const failures = [];
      results.forEach((result, i) => {
        if (result.status === "fulfilled") return;
        console.error(`Resyncing ${active[i].name} failed:`, result.reason);
        failures.push({ name: active[i].name, error: result.reason });
      });
      return failures;
    },
  };
}

/** The app's registry. projectStore.js's loadProject and resyncProject run it. */
export const projectData = createProjectData();
