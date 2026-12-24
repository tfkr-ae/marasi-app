// The app's launchpad store over the service client. The logic is in
// createLaunchpadStore.js and the API shapes in launchpadApi.js; this file
// binds them to the app's client and routes the stream's events to the store.
import { derived } from "svelte/store";
import { SetUnsavedDraftCount } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../lib/service/index.js";
import { loadSignals } from "../lib/openProgress.js";
import { createLaunchpadStore } from "./createLaunchpadStore.js";
import { createLaunchpadApi, launchpadsChangedBy, toConnection, toLaunch, toLaunchpadSummary } from "./launchpadApi.js";
import { STREAMED_PAIR_EVENTS, toRequestEvent, toResponseEvent, toStreamedEvent } from "./trafficApi.js";
import { reportUnsavedDraftCount } from "./draftGuards.js";
import { projectData } from "./projectData.js";
import { layoutAreas } from "./workspaceLayoutStore.js";
import { relinked } from "./relinked.js";

export {
  BLANK_REQUEST,
  advancedShown,
  connectProblemOf,
  connectionOf,
  dirtyLaunchpadIds,
  httpsOf,
  isDraftDirty,
  isEntrySelected,
  launchOf,
  needsMarasiUpdate,
  newestEntryOf,
  offersSent,
  pendingEntryIds,
  pendingLaunchOf,
  seededRaw,
  selectedEntryIds,
  sendOf,
  sendProblemOf,
  sentOf,
  sentText,
  unsavedDraftCount,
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
  // that kind's list rereads its links afterwards.
  linkEntriesToRecord: (selection, target) => relinked(api.linkEntriesToRecord(selection, target), target.Kind),
  unlinkEntriesFromRecord: (selection, target) => relinked(api.unlinkEntriesFromRecord(selection, target), target.Kind),
}, { advanced });

/** An entry's metadata, for the entry menu's view. */
export const entryMetadata = api.getMetadata;

projectData.register("launchpad", {
  signal: loadSignals.launchpads,
  clear: launchpadStore.clear,
  load: () => launchpadStore.populate(),
  resync: launchpadStore.resync,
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
service.on("traffic.changed", (event) => {
  const ids = launchpadsChangedBy(event);
  if (ids === null || ids.length) launchpadStore.onEntriesChanged(ids);
});

// Keeps the Go side told how many launchpads have unsaved drafts, so quitting
// can ask first. Returns the unsubscribe function.
export function reportUnsavedDrafts() {
  return reportUnsavedDraftCount(launchpadStore, (count) =>
    SetUnsavedDraftCount(count).catch((err) =>
      console.error("reporting unsaved launchpad drafts:", err),
    ),
  );
}
