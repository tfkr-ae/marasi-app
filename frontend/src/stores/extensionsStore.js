// The app's extensions store over the service client. The logic is in
// createExtensionsStore.js and the API shapes in extensionsApi.js; this file
// binds them to the app's client, routes the stream's events and joins the
// project load and resync.
import { service } from "../lib/service/index.js";
import { loadSignals } from "../lib/openProgress.js";
import { activeInstance } from "./activeConnection.js";
import { createExtensionsApi } from "./extensionsApi.js";
import { createExtensionsStore } from "./createExtensionsStore.js";
import { eventBatch } from "./eventBatch.js";
import { projectData } from "./projectData.js";

/** The page's api, which extensionLibraryStore.js shares. */
export const extensionsApi = createExtensionsApi(service, activeInstance);
export const extensionsStore = createExtensionsStore(extensionsApi);

const queueLog = eventBatch(extensionsStore.onLogs);

projectData.register("installedExtensions", {
  signal: loadSignals.extensionList,
  clear: () => {
    queueLog.clear();
    extensionsStore.clear();
  },
  hydrate: (bootstrap, options) =>
    extensionsStore
      .hydrate({ service: bootstrap.service, rigs: bootstrap.rigs }, options)
      .catch((err) => console.error("Hydrating the extensions failed:", err)),
  load: () => extensionsStore.load().catch((err) => console.error("Reading the extensions failed:", err)),
  resync: extensionsStore.resync,
});

for (const name of ["rig.added", "rig.updated", "rig.enabled"]) service.on(name, extensionsStore.onChanged);
service.on("rig.removed", extensionsStore.onRemoved);
service.on("rig.log", queueLog);
// Log lines are live only: they are missed while the stream is down, or when
// Marasi drops some for a client that falls behind.
for (const name of ["rig.resync", "stream.open"]) service.on(name, extensionsStore.readLogs);
for (const name of ["document.created", "document.updated", "document.deleted", "document.attachment.created", "document.attachment.deleted"]) {
  service.on(name, extensionsStore.onDocument);
}
for (const name of ["rig.secret.updated", "rig.secret.removed"]) {
  service.on(name, extensionsStore.onSecretChanged);
}
