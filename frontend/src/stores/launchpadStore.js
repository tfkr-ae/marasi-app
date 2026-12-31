// The app's launchpad store over the service client. The logic is in
// createLaunchpadStore.js and the API shapes in launchpadApi.js; this file
// binds them to the app's client and routes the stream's events to the store.
import { derived } from "svelte/store";
import { SetUnsavedDraftCount } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../lib/service/index.js";
import { loadSignals } from "../lib/openProgress.js";
import { select } from "../lib/storeSelect.js";
import { createLaunchpadStore, unsavedDraftCount } from "./createLaunchpadStore.js";
import { createLaunchpadApi, launchpadsChangedBy, toConnection, toLaunch, toLaunchpadSummary } from "./launchpadApi.js";
import { STREAMED_PAIR_EVENTS, toRequestEvent, toResponseEvent, toStreamedEvent } from "./trafficApi.js";
import { projectData } from "./projectData.js";
import { layoutAreas } from "./workspaceLayoutStore.js";
import { logbookStore } from "./logbookStore.js";

export {
  advancedShown,
  connectionsOf,
  dirtyLaunchpadIds,
  httpsOf,
  isDraftDirty,
  isEntrySelected,
  launchpadHostsSupported,
  launchOf,
  needsMarasiUpdate,
  newestEntryOf,
  offersSent,
  pendingEntryIds,
  pendingLaunchOf,
  selectedEntryIds,
  sendOf,
  sendProblemOf,
  launchURLOf,
  sentOf,
  sentText,
  viewOf,
} from "./createLaunchpadStore.js";

const api = createLaunchpadApi(service);

// Whether Advanced is on, kept with the Launchpad's saved layout.
const advanced = {
  subscribe: derived(layoutAreas.launchpad_dock, ($area) => $area.advanced).subscribe,
  set: (on) => layoutAreas.launchpad_dock.set({ advanced: on }),
};

export const launchpadStore = createLaunchpadStore({
  ...api,
  // As the Ledger's: target is { Kind: "finding" | "test_case", ID }, and
  // that record's links follow the change.
  linkEntriesToRecord: (selection, target) =>
    logbookStore.applyOwnChange(api.linkEntriesToRecord(selection, target), "link", selection, target),
  unlinkEntriesFromRecord: (selection, target) =>
    logbookStore.applyOwnChange(api.unlinkEntriesFromRecord(selection, target), "unlink", selection, target),
}, { advanced });

/** Reads the launchpads again after a change made outside the Launchpad. */
export const refreshLaunchpads = () =>
  launchpadStore.populate().catch((err) => console.error("Refreshing launchpads failed:", err));

/** An entry's metadata, for the entry menu's view. */
export const entryMetadata = api.getMetadata;

projectData.register("launchpad", {
  signal: loadSignals.launchpads,
  clear: launchpadStore.clear,
  load: () => launchpadStore.populate(),
  resync: launchpadStore.resync,
  defer: "demand",
});

const logged = (what) => (promise) =>
  Promise.resolve(promise).catch((err) => console.error(`Launchpad ${what} failed:`, err));

service.on("traffic.request", (request) => logged("request arrival")(launchpadStore.onRequest(toRequestEvent(request))));
service.on("traffic.response", (response) => logged("response arrival")(launchpadStore.onResponse(toResponseEvent(response))));
for (const name of STREAMED_PAIR_EVENTS) {
  service.on(name, (data) => launchpadStore.onStreamedPair(toStreamedEvent(data)));
}
service.on("launch.started", (launch) => launchpadStore.onLaunchStarted(toLaunch(launch)));
for (const ended of ["launch.completed", "launch.failed", "launch.cancelled"]) {
  service.on(ended, (launch) => logged("launch end")(launchpadStore.onLaunchFinished(toLaunch(launch))));
}

for (const name of ["launch.connection.opened", "launch.connection.closed"]) {
  service.on(name, (connection) => launchpadStore.onLaunchConnection(toConnection(connection)));
}

// Another client's launchpad changes (the CLI, another app) show without a
// resync. A deleted launchpad's dirty draft is kept (orphanedDrafts).
service.on("launchpad.created", (launchpad) => launchpadStore.onLaunchpadCreated(toLaunchpadSummary(launchpad)));
service.on("launchpad.updated", (launchpad) => launchpadStore.onLaunchpadUpdated(toLaunchpadSummary(launchpad)));
service.on("launchpad.deleted", ({ id }) => logged("delete")(launchpadStore.onLaunchpadDeleted({ ID: id })));
service.on("launchpad.linked", ({ launchpad_id }) => launchpadStore.onEntriesChanged([launchpad_id]));
service.on("launchpad.unlinked", ({ launchpad_id }) => launchpadStore.onEntriesChanged([launchpad_id]));
service.on("launchpad.entries_moved", ({ source_launchpad_id, target_launchpad_id }) =>
  launchpadStore.onEntriesChanged([source_launchpad_id, target_launchpad_id]),
);
service.on("launchpad.entry_renamed", ({ launchpad_id, request_id, name }) =>
  launchpadStore.onEntryRenamed({ LaunchpadID: launchpad_id, ID: request_id, Name: name }),
);
service.on("traffic.changed", (event) => {
  const ids = launchpadsChangedBy(event);
  if (ids === null || ids.length) launchpadStore.onEntriesChanged(ids);
});

// Keeps the Go side told how many launchpads have unsaved drafts, so quitting
// can ask first. Returns the unsubscribe function.
export function reportUnsavedDrafts() {
  return select(launchpadStore, unsavedDraftCount).subscribe((count) =>
    SetUnsavedDraftCount(count).catch((err) =>
      console.error("reporting unsaved launchpad drafts:", err),
    ),
  );
}
