// App-wide Workshop store over the connected Marasi service client.
// Subscribes to all workshop.* SSE events on startup so the live Bench hook
// indicator dot on the app rail stays current even off /workshop.
import { service } from "../lib/service/index.js";
import { loadSignals } from "../lib/openProgress.js";
import { createWorkshopApi } from "./workshopApi.js";
import { createWorkshopStore } from "./createWorkshopStore.js";
import { projectData } from "./projectData.js";

export const workshopApi = createWorkshopApi(service);
export const workshopStore = createWorkshopStore(workshopApi);

projectData.register("workshop", {
  signal: loadSignals.extensionList,
  clear: () => workshopStore.clear(),
  hydrate: (bootstrap, options) =>
    workshopStore
      .hydrate({ service: bootstrap.service, hook: bootstrap.workshop_hook }, options)
      .catch((err) => console.error("Hydrating Workshop hook state failed:", err)),
  load: () =>
    workshopStore.load().catch((err) => console.error("Reading Workshop hook state failed:", err)),
  resync: () => workshopStore.resync(),
});

service.on("workshop.snippet.created", workshopStore.onSnippetUpsert);
service.on("workshop.snippet.updated", workshopStore.onSnippetUpsert);
service.on("workshop.snippet.deleted", workshopStore.onSnippetDeleted);
service.on("workshop.run.completed", workshopStore.onRunCompleted);
service.on("workshop.hook.attached", workshopStore.onHookStatus);
service.on("workshop.hook.detached", workshopStore.onHookStatus);
service.on("workshop.hook.pending", workshopStore.onHookStatus);
service.on("workshop.hook.log", workshopStore.onHookLog);
service.on("stream.open", workshopStore.onStreamOpen);
