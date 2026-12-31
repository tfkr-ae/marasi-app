// Project startup and resync over GET /project/bootstrap?client=marasi-app,
// with transparent fallback to granular store reads when an older Marasi
// returns 404. Pure of Wails bindings so tests can run it over fake clients.
import { APP_CLIENT, clearClientSettingsCache, primeClientSettings, seedClientSettings } from "./clientSettingsApi.js";
import { isSuperseded } from "../lib/service/errors.js";

const isBootstrapNotFound = (err) => err?.status === 404 || err?.code === "not_found";

function defaultScheduleBackground(fn) {
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => setTimeout(fn, 0));
  } else {
    setTimeout(fn, 0);
  }
}

async function fetchBootstrap(link) {
  try {
    return await link.get("/project/bootstrap", { client: APP_CLIENT });
  } catch (err) {
    if (isBootstrapNotFound(err)) return null;
    throw err;
  }
}

/**
 * Builds `{ loadProject, resyncProject }` over `client` and `projectData`.
 *
 * - `loadProject(path, part, live, { openEvents })`: calls
 *   `GET /project/bootstrap?client=marasi-app` first; on 200, seeds
 *   clientSettingsApi from `bootstrap.client_settings.items`, hydrates Home
 *   and shell stores directly (zero duplicate startup reads), calls
 *   `openEvents({ lastEventId: bootstrap.last_event_id })` for a gap-free
 *   `/events` handoff, and schedules `defer: "background"` stores after Home
 *   paints. On 404 (older Marasi), opens a fresh `/events` stream and falls
 *   back to `primeClientSettings` + granular `projectData.load()`.
 * - `resyncProject()`: calls `GET /project/bootstrap?client=marasi-app` first
 *   and hydrates/resyncs in place, falling back to granular `projectData.resync()`
 *   on 404 or transient bootstrap failure.
 */
export function createProjectLoader({
  client,
  projectData,
  resetProject = async () => {},
  scheduleBackground = defaultScheduleBackground,
}) {
  async function loadProject(path, part = () => {}, live = () => true, { openEvents } = {}) {
    const link = client.bind?.() ?? client;
    const active = () => live() && (link.live?.() ?? true);
    clearClientSettingsCache(client);

    let bootstrap = null;
    try {
      [, bootstrap] = await Promise.all([resetProject(path, active), fetchBootstrap(link)]);
    } catch (err) {
      if (!active() || isSuperseded(err)) return;
      throw err;
    }
    if (!active()) return;

    if (bootstrap) {
      if (bootstrap.client_settings) {
        seedClientSettings(client, bootstrap.client_settings.items);
      } else {
        primeClientSettings(client);
      }
      try {
        await projectData.load(part, active, { bootstrap });
      } finally {
        clearClientSettingsCache(client);
      }
      if (!active()) return;
      openEvents?.({ lastEventId: bootstrap.last_event_id || "" });
      scheduleBackground(() => {
        if (active()) projectData.loadBackground(active);
      });
      return;
    }

    // 404 fallback (older Marasi): open a fresh event stream before granular
    // reads so live updates during the load are not missed.
    openEvents?.({ lastEventId: "" });
    primeClientSettings(client);
    try {
      await projectData.load(part, active);
    } finally {
      clearClientSettingsCache(client);
    }
  }

  async function resyncProject() {
    const link = client.bind?.() ?? client;
    const active = () => link.live?.() ?? true;
    clearClientSettingsCache(client);

    let bootstrap = null;
    try {
      bootstrap = await fetchBootstrap(link);
    } catch (err) {
      if (!active() || isSuperseded(err)) return [];
      bootstrap = null;
    }
    if (!active()) return [];

    if (bootstrap) {
      if (bootstrap.client_settings) {
        seedClientSettings(client, bootstrap.client_settings.items);
      } else {
        primeClientSettings(client);
      }
      try {
        return await projectData.resync({ bootstrap });
      } finally {
        clearClientSettingsCache(client);
      }
    }

    primeClientSettings(client);
    try {
      return await projectData.resync();
    } finally {
      clearClientSettingsCache(client);
    }
  }

  return { loadProject, resyncProject };
}
