// A list setting with an app default and a project override
// (docs/adr/2026-10-16-app-defaults-with-project-overrides.md): a project
// that edits it keeps its own list in a client setting, and otherwise
// follows the default. It is read once and kept until a write or `forget()`
// (a project switch or a resync), so reads don't each cost a settings call.
import { createClientSettings } from "./clientSettingsApi.js";
import { createEchoTracker } from "./ownWriteEcho.js";

/**
 * The list over `client`, kept under the client setting `key`. `normalize`
 * gives a list as it is stored; `getDefault()` and `setDefault(list)` reach
 * the app default.
 */
export function createProjectList(client, { key, normalize, getDefault, setDefault }) {
  const settings = createClientSettings(client);
  // A promise of { list, own }, or null until read.
  let cached = null;
  // Bumped by forget(), so a write that ends after it isn't taken for the
  // list read since, which may be another project's.
  let version = 0;
  const ownWrites = createEchoTracker();

  async function load() {
    const setting = await settings.get(key);
    if (setting) {
      if (!Array.isArray(setting.value)) throw new Error(`${key} is not a list`);
      return { list: setting.value, own: true };
    }
    return { list: (await getDefault()) ?? [], own: false };
  }

  function read() {
    if (!cached) {
      const reading = load();
      cached = reading;
      reading.catch(() => {
        if (cached === reading) cached = null;
      });
    }
    return cached;
  }

  return {
    /** The project's effective list: its own, or the app default. */
    effective: async () => [...(await read()).list],
    /** True when the project keeps its own list, false when it follows the default. */
    hasOwn: async () => (await read()).own,
    /** Gives the project its own list. */
    async set(values) {
      const list = normalize(values);
      const asked = version;
      const echo = ownWrites.begin(key);
      try {
        await settings.set(key, list);
        echo.done();
      } catch (err) {
        echo.cancel();
        throw err;
      }
      cached = asked === version ? Promise.resolve({ list, own: true }) : null;
    },
    /** Drops the project's own list, so it follows the app default. */
    async reset() {
      const echo = ownWrites.begin(key);
      try {
        await settings.delete(key);
        echo.done();
      } catch (err) {
        echo.cancel();
        throw err;
      }
      cached = null;
    },
    getDefault: async () => (await getDefault()) ?? [],
    async setDefault(values) {
      await setDefault(normalize(values));
      cached = null;
    },
    /** Consumes one pending echo for this key, returning true if it was our own write. */
    takeOwnEcho: () => ownWrites.take(key),
    /** Drops only the cached value so the next read fetches afresh without clearing pending echoes. */
    invalidate() {
      version++;
      cached = null;
    },
    /** Reads the project's list afresh on next use. */
    forget() {
      version++;
      ownWrites.clear();
      cached = null;
    },
  };
}
