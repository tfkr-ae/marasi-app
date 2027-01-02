// The source exclusion (GLOSSARY): the sources the Ledger, its counts, the
// sitemap and saved-query counts leave out. A project that changes them keeps
// its own list in the client setting `ledger.source_exclusion`, apart from
// its content types (projectList.js).
//
// A Marasi before ba2367a ignores the option on reads and refuses it in a
// selection, so nothing is hidden by source there: `effective()` is empty,
// and no caller has to ask which Marasi it is.
import { normalizeSources } from "../lib/ledger/sources.js";
import { createProjectList } from "./projectList.js";

/** The project setting that holds the project's own hidden sources. */
export const SOURCE_EXCLUSION_KEY = "ledger.source_exclusion";

// A Marasi with the option refuses a source it doesn't know; an older one
// ignores the parameter. A Marasi before #209 knows armory and launchpad but
// rejects rig with 400; a current one answers 204 for exclude_source=rig.
// Neither probe needs an open project.
async function readSupportedSources(client) {
  try {
    await client.get("/traffic/query", { exclude_source: "unknown" });
    return [];
  } catch (err) {
    if (err?.status !== 400) throw err;
  }
  try {
    await client.get("/traffic/query", { exclude_source: "rig" });
    return ["armory", "launchpad", "rig"];
  } catch (err) {
    if (err?.status === 400) return ["armory", "launchpad"];
    throw err;
  }
}

/**
 * The source exclusion over `client`, with the app default from `appConfig`
 * (`getDefaultSources()`, `setDefaultSources(sources)`).
 */
export function createSourceExclusion(client, appConfig) {
  const list = createProjectList(client, {
    key: SOURCE_EXCLUSION_KEY,
    normalize: normalizeSources,
    getDefault: () => appConfig.getDefaultSources(),
    setDefault: (sources) => appConfig.setDefaultSources(sources),
  });
  // A promise of which sources Marasi supports, or null until asked.
  let support = null;

  function supportedSources() {
    if (!support) {
      const reading = readSupportedSources(client);
      support = reading;
      reading.catch(() => {
        if (support === reading) support = null;
      });
    }
    return support;
  }

  // A source this Marasi doesn't know would fail every read, so it is left out.
  async function effective() {
    const [allowed, sources] = await Promise.all([supportedSources(), list.effective()]);
    return allowed.length ? normalizeSources(sources).filter((id) => allowed.includes(id)) : [];
  }

  return {
    /** The sources every read leaves out: [] when Marasi can't leave any out. */
    effective,
    /** { sources, own, supported, supportedSources }: `own` as in projectList.js. */
    read: async () => {
      const [allowed, sources, own] = await Promise.all([supportedSources(), effective(), list.hasOwn()]);
      return { sources, own, supported: allowed.length > 0, supportedSources: allowed };
    },
    /** Gives the project its own list. */
    set: list.set,
    /** Drops the project's own list, so it follows the app default. */
    reset: list.reset,
    getDefault: list.getDefault,
    setDefault: list.setDefault,
    takeOwnEcho: list.takeOwnEcho,
    invalidate: list.invalidate,
    /** Asks for the project's list and Marasi's support afresh on next use. */
    forget() {
      support = null;
      list.forget();
    },
  };
}

/**
 * Everything the Ledger leaves out, as the shared traffic reads take it
 * (trafficApi.js): `effective()` resolves to { types, sources }.
 */
export function createLedgerExclusion(exclusion, sources) {
  return {
    async effective() {
      const [types, hidden] = await Promise.all([exclusion.effective(), sources.effective()]);
      return { types, sources: hidden };
    },
  };
}
