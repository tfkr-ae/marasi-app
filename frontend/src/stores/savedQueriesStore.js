// The app's saved queries over the service client: app-wide ones stay in
// the app config (Go bindings), the project's own are client settings on
// the service. The logic lives in createSavedQueriesStore.js, which tests
// load with a fake API.
import { backgroundCountGate } from "./createMatchCounts.js";
import {
  GetAppSavedQueries,
  SaveAppSavedQueries,
  SetHiddenBuiltinQueries,
} from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../lib/service/index.js";
import { createSavedQueriesStore, visibleSavedQueries } from "./createSavedQueriesStore.js";
import { createSavedQueriesApi } from "./savedQueriesApi.js";
import { ledgerExclusion } from "./ledgerStore";
import { projectData } from "./projectData.js";
import { loadSignals } from "../lib/openProgress.js";
import { followCountChanges } from "./countChanges.js";

export {
  activeSavedQuery,
  canSaveQuery,
  hiddenBuiltinCount,
  savedQueryGroups,
} from "./createSavedQueriesStore.js";

export const savedQueriesStore = createSavedQueriesStore(
  createSavedQueriesApi(service, {
    appConfig: {
      getAppSavedQueries: () => GetAppSavedQueries(),
      saveAppSavedQueries: (list) => SaveAppSavedQueries(list),
      setHiddenBuiltins: (ids) => SetHiddenBuiltinQueries(ids),
    },
    exclusion: ledgerExclusion,
  }),
  { gate: backgroundCountGate },
);

// The project's saved queries belong to the project open; a resync reads
// them again, since another client may have saved one. Match counts are
// deferred until LedgerToolbar mounts (avoiding background count scans on
// Home startup), and re-scheduled on load/resync while mounted. New traffic
// or another client's change (countChanges.js) marks them stale and
// recounts only while the menu is open; opening it recounts. A switch
// forgets the last project's.
let toolbarMounted = false;
export function setSavedQueriesToolbarMounted(mounted) {
  toolbarMounted = mounted;
  if (mounted) savedQueriesStore.scheduleCounts();
}

projectData.register("savedQueries", {
  signal: loadSignals.traffic,
  clear: savedQueriesStore.clearCounts,
  load: async () => {
    await savedQueriesStore.load();
    if (toolbarMounted) savedQueriesStore.scheduleCounts();
  },
  resync: async () => {
    await savedQueriesStore.loadProject();
    if (toolbarMounted) savedQueriesStore.scheduleCounts();
  },
});
followCountChanges(service, savedQueriesStore.countsChanged);
service.on("client_setting.updated", savedQueriesStore.onSettingUpdated);
service.on("client_setting.deleted", savedQueriesStore.onSettingDeleted);

/** The visible saved queries as the query box's ready-made suggestions ({ label, query }). */
// Only recomputes when queries or hiddenBuiltins change, not on every count update.
export const readyMadeQueries = {
  subscribe(run) {
    let lastQueries = null;
    let lastHidden = null;
    return savedQueriesStore.subscribe((state) => {
      if (state.queries === lastQueries && state.hiddenBuiltins === lastHidden) return;
      lastQueries = state.queries;
      lastHidden = state.hiddenBuiltins;
      run(visibleSavedQueries(state).map((q) => ({ label: q.name, query: q.query })));
    });
  },
};
