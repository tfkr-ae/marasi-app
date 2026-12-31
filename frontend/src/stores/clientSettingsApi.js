// The app's per-project settings, stored in the open project on the service
// under the client `marasi-app` (docs/adr/2026-10-16-app-defaults-with-project-overrides.md).
// Marasi publishes metadata-only `client_setting.updated` and
// `client_setting.deleted` events so each store can reread only the changed
// key while ignoring the echo of its own writes.

import { orNull } from "./trafficApi.js";

/** The client name the app's project settings live under. */
export const APP_CLIENT = "marasi-app";

const settingPath = (key) => `/client-settings/${APP_CLIENT}/${key.split("/").map(encodeURIComponent).join("/")}`;

// Optional per-client snapshot cache primed during project load/resync so all
// stores (exclusion, hidden headers, highlights, saved queries) share ONE
// `GET /client-settings/marasi-app` request instead of 4 separate HTTP calls.
// Any write/delete clears all primed snapshots (including bound clients).
const primed = new Map(); // client -> Promise<Array<setting>>

export function clearClientSettingsCache(client) {
  primed.delete(client);
}

/** Seeds the primed cache directly from a bootstrap snapshot (zero HTTP). */
export function seedClientSettings(client, items) {
  primed.set(client, Promise.resolve(Array.isArray(items) ? items : []));
}

export function primeClientSettings(client) {
  const pending = Promise.resolve(client.get(`/client-settings/${APP_CLIENT}`)).then(
    (answer) => answer?.items ?? [],
    (err) => {
      if (primed.get(client) === pending) primed.delete(client);
      throw err;
    },
  );
  // Prevent unhandled rejection if a caller clears before awaiting.
  pending.catch(() => {});
  primed.set(client, pending);
}

/**
 * `{list, get, set, delete}` over `client`. Settings are
 * `{client, key, value, updated_at}`; `get` resolves to null for a key the
 * project doesn't have, and deleting a missing key is no error. A write
 * takes the client's own `options`, such as `headers`.
 */
export function createClientSettings(client) {
  return {
    /** The settings whose keys start with `prefix`, sorted by key. */
    async list(prefix) {
      const snapshot = primed.get(client);
      if (snapshot) {
        const items = await snapshot;
        return items.filter((item) => item.key.startsWith(prefix));
      }
      const answer = await client.get(`/client-settings/${APP_CLIENT}`, { prefix });
      return answer?.items ?? [];
    },
    async get(key) {
      const snapshot = primed.get(client);
      if (snapshot) {
        const items = await snapshot;
        return items.find((item) => item.key === key) ?? null;
      }
      return orNull(client.get(settingPath(key)));
    },
    set: (key, value, options) => {
      primed.clear();
      return client.put(settingPath(key), { value }, undefined, options);
    },
    delete: async (key, options) => {
      primed.clear();
      await client.del(settingPath(key), undefined, undefined, options);
    },
  };
}
