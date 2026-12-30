// The project store bound to the app: the service client, the native
// unsaved-work prompt, and the app's full project load. The open flow is in
// createProjectStore.js.
import { derived, get } from "svelte/store";
import { ConfirmProjectSwitch, RecentProjects, RemoveRecentProject, RenameRecentProject } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../lib/service/index.js";
import { projectName } from "../lib/openProgress.js";
import { activeProject, resetProject } from "../stores.js";
import { createProjectApi } from "./projectApi.js";
import { createProjectStore } from "./createProjectStore.js";
import { projectData } from "./projectData.js";
import { APP_CLIENT, clearClientSettingsCache, primeClientSettings } from "./clientSettingsApi.js";
import { activeConnectionId } from "./activeConnection.js";
import { interfaceStores } from "./interfaceStoresStore.js";
import { toolDocuments } from "../lib/tools/documents.js";
// serviceLogStore registers itself with projectData when its module loads,
// and isn't imported elsewhere before the first load.
import "./serviceLogStore.js";

/**
 * Loads the service's project at `path` into every store, on connecting and
 * after each switch. `part(signal)` tells the opening screen what loads
 * next. It stops once `live()` is false (a newer load superseded it).
 * Stores join through projectData.register (projectData.js).
 */
export async function loadProject(path, part = () => {}, live = () => true) {
  clearClientSettingsCache(service);
  await resetProject(projectName(path), live);
  if (live()) primeClientSettings(service);
  try {
    await projectData.load(part, live);
  } finally {
    clearClientSettingsCache(service);
  }
}

/**
 * Brings every store up to date in place after a stream reset (expired or invalid) on the same
 * project: drafts, selection, scroll and open drawers stay.
 */
export async function resyncProject() {
  primeClientSettings(service);
  try {
    return await projectData.resync();
  } finally {
    clearClientSettingsCache(service);
  }
}

export const projectStore = createProjectStore(
  createProjectApi(service, {
    async confirmSwitch(openWebSockets = 0) {
      await toolDocuments.saveBeforeLeaving();
      if (!(await ConfirmProjectSwitch(openWebSockets))) return false;
      await interfaceStores.saveBeforeLeaving();
      return true;
    },
    loadProject,
    recentProjects: () => RecentProjects(get(activeConnectionId)),
    renameRecentProject: (path, name, newPath) => RenameRecentProject(get(activeConnectionId), path, name, newPath),
    removeRecentProject: (path) => RemoveRecentProject(get(activeConnectionId), path),
  }),
);

/** The open in progress (lib/openProgress.js state), or null. */
export const opening = derived(projectStore, (state) => state.opening);
/** Whether the opening screen is up: slow opens and failures. */
export const openingShown = derived(projectStore, (state) => state.shown);
/** The project loaded, `{name, path}`, or null until the first has. */
export const loadedProject = derived(projectStore, (state) => state.loaded);
/** The part of the project the first load on connecting waits on, `{index, label}`, or null. */
export const startupPart = derived(projectStore, (state) => state.startupPart);
/** Bumped after each switch's load, so the pages mount afresh. */
export const pagesKey = derived(projectStore, (state) => state.generation);

// The window, Home and the report name the loaded project.
loadedProject.subscribe((project) => project && activeProject.set(project.name));

// Drop any primed client-settings snapshot if another client writes while a
// project load or resync is still in flight.
for (const name of ["client_setting.updated", "client_setting.deleted"]) {
  service.on(name, (event) => {
    if (event?.client === APP_CLIENT) clearClientSettingsCache(service);
  });
}
