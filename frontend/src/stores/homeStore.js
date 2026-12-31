// Home's store over the service client. The logic is in createHomeStore.js
// and the API shapes in homeApi.js; this file binds them to the app's
// client and routes the stream's events to the store.
import { derived } from "svelte/store";
import { service } from "../lib/service/index.js";
import { createHomeApi } from "./homeApi.js";
import { createHomeStore } from "./createHomeStore.js";
import { loadSignals } from "../lib/openProgress.js";
import { projectData } from "./projectData.js";

export const homeStore = createHomeStore(createHomeApi(service));
// Pause background dashboard/status-class polling until Home mounts.
homeStore.setActive(false);

export const listenerActive = derived(homeStore, ($home) => $home.listener.status);

projectData.register("home", {
  signal: loadSignals.logs,
  clear: homeStore.clear,
  hydrate: homeStore.hydrate,
  load: homeStore.populate,
  resync: homeStore.resync,
});

service.on("listener.started", homeStore.onListener);
service.on("listener.updated", homeStore.onListener);
service.on("listener.stopped", homeStore.onListener);
service.on("job.complete", homeStore.onJobComplete);
service.on("scope.updated", homeStore.onScope);
// Captured traffic and interceptions change Requests and Intercepted.
service.on("traffic.request", homeStore.onRequest);
service.on("traffic.response", homeStore.onResponse);
// Another client's notes, launchpads and deletes change the dashboard counts.
for (const name of ["note.updated", "note.deleted", "launchpad.created", "launchpad.deleted"]) {
  service.on(name, homeStore.onCountsChanged);
}
service.on("traffic.changed", (event) => {
  if (event?.change === "delete" || event?.change === "note") homeStore.onCountsChanged();
});
