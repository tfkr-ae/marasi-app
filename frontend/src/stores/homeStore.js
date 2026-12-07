// Home's store over the service client. The logic is in createHomeStore.js
// and the API shapes in homeApi.js; this file binds them to the app's
// client and routes the stream's events to the store.
import { writable } from "svelte/store";
import { service } from "../lib/service/index.js";
import { createHomeApi } from "./homeApi.js";
import { createHomeStore } from "./createHomeStore.js";
import { loadSignals } from "../lib/openProgress.js";
import { projectData } from "./projectData.js";

// The listener modal reads this shared `listener` store (re-exported by
// stores.js). Defining it here avoids a circular import with stores.js.
export const listener = writable({
  status: false,
  address: "127.0.0.1",
  port: "8080",
});

export const homeStore = createHomeStore(createHomeApi(service));
// Pause background dashboard/status-class polling until Home mounts.
homeStore.setActive(false);

projectData.register("home", {
  signal: loadSignals.logs,
  clear: homeStore.clear,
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

// The listener modal still reads the shared `listener` store; only publish
// when the listener object actually changes (Svelte 4 treats objects as unequal).
let lastListener = null;
homeStore.subscribe((state) => {
  if (state.listener === lastListener) return;
  lastListener = state.listener;
  listener.set(state.listener);
});
