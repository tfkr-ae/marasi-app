// The app's per-project settings, stored in the open project on the service
// under the client `marasi-app` (docs/adr/2026-10-16-app-defaults-with-project-overrides.md).
// The service publishes no event when one changes, so whoever writes one
// updates its own store after the write.

/** The client name the app's project settings live under. */
export const APP_CLIENT = "marasi-app";

const settingPath = (key) => `/client-settings/${APP_CLIENT}/${key.split("/").map(encodeURIComponent).join("/")}`;

// Optional per-client snapshot cache primed during project load/resync so all
// stores (exclusion, hidden headers, highlights, saved queries) share ONE
// `GET /client-settings/marasi-app` request instead of 4 separate HTTP calls.
// Any write/delete clears all primed snapshots (including bound clients).
const primed = new Map(); // client -> Promise<Array<setting>>

export function clearClientSettingsCache(client) {
  if (client) primed.delete(client);
  else primed.clear();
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
  return pending;
}

/**
 * `{list, get, set, delete}` over `client`. Settings are
 * `{client, key, value, updated_at}`; `get` resolves to null for a key the
 * project doesn't have, and deleting a missing key is no error.
 */
export function createClientSettings(client) {
  return {
    /** The settings whose keys start with `prefix`, sorted by key. */
    async list(prefix = "") {
      const snapshot = primed.get(client);
      if (snapshot) {
        const items = await snapshot;
        return prefix ? items.filter((item) => item.key.startsWith(prefix)) : [...items];
      }
      const answer = await client.get(`/client-settings/${APP_CLIENT}`, prefix ? { prefix } : undefined);
      return answer?.items ?? [];
    },
    async get(key) {
      const snapshot = primed.get(client);
      if (snapshot) {
        const items = await snapshot;
        return items.find((item) => item.key === key) ?? null;
      }
      try {
        return await client.get(settingPath(key));
      } catch (err) {
        if (err?.code === "not_found") return null;
        throw err;
      }
    },
    set: (key, value) => {
      primed.clear();
      return client.put(settingPath(key), { value });
    },
    delete: async (key) => {
      primed.clear();
      await client.del(settingPath(key));
    },
  };
}
