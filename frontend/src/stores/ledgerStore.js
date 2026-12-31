// The app's Ledger store over the service client. The logic is in
// createLedgerStore.js and the API shapes in ledgerApi.js and trafficApi.js;
// this file binds them to the app's client, routes the stream's traffic and
// WebSocket events to the store, and registers it for the project's load
// and resync.
import {
  GetDefaultContentTypeExclusion,
  GetDefaultSourceExclusion,
  SetDefaultContentTypeExclusion,
  SetDefaultSourceExclusion,
} from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { get } from "svelte/store";
import { service } from "../lib/service/index.js";
import { layoutAreas } from "./workspaceLayoutStore.js";
import { loadSignals } from "../lib/openProgress.js";
import { armoryStore } from "./armoryStore";
import { logbookStore } from "./logbookStore.js";
import { APP_CLIENT } from "./clientSettingsApi.js";
import { createExclusion, EXCLUSION_KEY } from "./contentTypeExclusion.js";
import { createLedgerExclusion, createSourceExclusion, SOURCE_EXCLUSION_KEY } from "./sourceExclusion.js";
import { createLedgerApi, toUpgradeEvent } from "./ledgerApi.js";
import { STREAMED_PAIR_EVENTS, toRequestEvent, toResponseEvent, toStreamedEvent } from "./trafficApi.js";
import { createLedgerStore, FLUSH_INTERVAL_MS } from "./createLedgerStore.js";
import { projectData } from "./projectData.js";
import { followCountChanges } from "./countChanges.js";
import { migrateOldHighlights } from "./ledger/highlightMigration.js";
import { isSuperseded } from "../lib/service/errors.js";

export {
  allSelectedLabel,
  selectionSize,
  countLabel,
  drawerKeybindingState,
  focusedPair,
  hiddenCount,
  indexWarning,
  isLiveNewestFirst,
  isQueryActive,
  newMatchesKind,
  newMatchesLabel,
  rowMenuTarget,
  selectionTarget,
  tableRows,
  tableRowsMeta,
  tableRowIndexMap,
} from "./createLedgerStore.js";

// The project's content-type exclusion. The app default stays in the app config.
const contentTypeExclusion = createExclusion(service, {
  getDefaultExclusion: () => GetDefaultContentTypeExclusion(),
  setDefaultExclusion: (types) => SetDefaultContentTypeExclusion(types),
});

// The project's hidden sources, with their app default in the app config too.
const sourceExclusion = createSourceExclusion(service, {
  getDefaultSources: () => GetDefaultSourceExclusion(),
  setDefaultSources: (sources) => SetDefaultSourceExclusion(sources),
});

/**
 * What the project hides, by content type and source, which every traffic
 * read leaves out: the Ledger's, the sitemap's and saved-query counts.
 */
export const ledgerExclusion = createLedgerExclusion(contentTypeExclusion, sourceExclusion);

const api = createLedgerApi(service, { exclusion: contentTypeExclusion, sources: sourceExclusion });

export const ledgerStore = createLedgerStore({
  ...api,
  // The findings' and test cases' links follow each change.
  linkTraffic: (selection, target) =>
    logbookStore.applyOwnChange(api.linkTraffic(selection, target), "link", selection, target),
  unlinkTraffic: (selection, target) =>
    logbookStore.applyOwnChange(api.unlinkTraffic(selection, target), "unlink", selection, target),
  // Deleting drops the pairs' links too.
  deleteTraffic: (selection) => logbookStore.applyOwnChange(api.deleteTraffic(selection), "delete", selection),
  // Armory templates go through their store, so its list stays current.
  sendToArmory: (requestId) => armoryStore.createTemplateFromRequest(requestId),
});

// The dock's and drawer's sizes outlast a restart (lib/workspaceLayout.js):
// the saved areas set the store's layout, and the store's layout changes
// save them. Setting an area to equal values does nothing, which ends the echo.
let lastLayout = null;
const syncLayout = () =>
  ledgerStore.applyLayout({ dock: get(layoutAreas.ledger_dock), drawer: get(layoutAreas.ledger_drawer) });
layoutAreas.ledger_dock.subscribe(syncLayout);
layoutAreas.ledger_drawer.subscribe(syncLayout);
ledgerStore.subscribe(({ layout }) => {
  if (layout === lastLayout) return;
  lastLayout = layout;
  layoutAreas.ledger_dock.set(layout.dock);
  layoutAreas.ledger_drawer.set({
    split: layout.drawer.split,
    leftExpanded: layout.drawer.leftExpanded,
    rightExpanded: layout.drawer.rightExpanded,
  });
});

projectData.register("ledger", {
  signal: loadSignals.traffic,
  clear: ledgerStore.clear,
  load: async () => {
    await ledgerStore.populate();
    migrateOldHighlights(service)
      .then((result) => {
        if (result?.highlighted > 0) ledgerStore.refresh();
      })
      .catch((err) => {
        if (!isSuperseded(err)) console.error("Migrating old highlights failed:", err);
      });
  },
  resync: ledgerStore.resync,
  defer: "demand",
});

let flushTimer = null;
function scheduleFlush() {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (ledgerStore.flush()) scheduleFlush();
  }, FLUSH_INTERVAL_MS);
}

service.on("traffic.request", (data) => {
  ledgerStore.onRequest(toRequestEvent(data));
  scheduleFlush();
});
service.on("traffic.response", (data) => {
  ledgerStore.onResponse(toResponseEvent(data));
  scheduleFlush();
});
// A streamed pair's row follows its streamed state from the moment it starts.
for (const name of STREAMED_PAIR_EVENTS) {
  service.on(name, (data) => ledgerStore.onStreamedPair(toStreamedEvent(data)));
}
// An upgrade's row follows its connection; a handshake that failed or was
// dropped opens none, so only its row changes.
service.on("websocket.opened", (conn) => ledgerStore.patchWebSocketMetadata(toUpgradeEvent(conn)));
service.on("websocket.closed", (conn) => ledgerStore.patchWebSocketMetadata(toUpgradeEvent(conn)));
service.on("websocket.handshake_ended", (event) => ledgerStore.patchWebSocketMetadata(toUpgradeEvent(event)));
// Changes another client makes (the CLI, another app) show without a resync.
service.on("traffic.changed", ledgerStore.onTrafficChanged);
service.on("metadata.updated", ledgerStore.onMetadataUpdated);
service.on("note.updated", ledgerStore.onNoteUpdated);
service.on("note.deleted", ledgerStore.onNoteDeleted);
service.on("traffic.index_complete", ledgerStore.onIndexComplete);
// A remembered count (reused by a re-sort and ⌘A) is dropped after any
// change that can alter it, including a finished search index.
followCountChanges(service, ledgerStore.forgetCount);
service.on("traffic.index_complete", () => ledgerStore.forgetCount());
for (const name of ["client_setting.updated", "client_setting.deleted"]) {
  service.on(name, ({ client, key } = {}) => {
    if (client !== APP_CLIENT) return;
    if (key === EXCLUSION_KEY && !contentTypeExclusion.takeOwnEcho()) {
      ledgerStore.onExclusionSetting("types");
    } else if (key === SOURCE_EXCLUSION_KEY && !sourceExclusion.takeOwnEcho()) {
      ledgerStore.onExclusionSetting("sources");
    }
  });
}
