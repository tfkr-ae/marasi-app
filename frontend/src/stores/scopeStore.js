// Compass's scope store over the service client. The logic is in
// createScopeStore.js and the API shapes in scopeApi.js; this file binds
// them to the app's client and the extensions list, follows scope.updated,
// and registers the store with project data.
import { service } from "../lib/service/index.js";
import { loadSignals } from "../lib/openProgress.js";
import { extensions } from "../stores.js";
import { createScopeApi } from "./scopeApi.js";
import { createScopeStore } from "./createScopeStore.js";
import { createGlobalScopeStore } from "./createGlobalScopeStore.js";
import { projectData } from "./projectData.js";

// stores.js imports this module before it defines `extensions`, so the list
// is read only once Compass subscribes.
export const scopeStore = createScopeStore(createScopeApi(service), {
  extensions: { subscribe: (run) => extensions.subscribe(run) },
});

projectData.register("scope", {
  signal: loadSignals.scope,
  clear: scopeStore.clear,
  load: scopeStore.load,
  resync: scopeStore.resync,
});

service.on("scope.updated", scopeStore.onUpdated);

// This machine's global scope rules, for Settings › Scope and Compass's
// Reset built-ins. They aren't project data: Settings reads them when its
// Scope section opens, and scope.globals.updated keeps them live. A global
// write reaches the open project's copies through scope.updated.
export const globalScopeStore = createGlobalScopeStore(createScopeApi(service));

service.on("scope.globals.updated", globalScopeStore.onUpdated);
