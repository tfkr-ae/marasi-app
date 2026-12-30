// The highlight palette over the service client: the app's colours and
// labels stay in the app config (Go bindings), the project's labels are
// client settings on the service. The logic lives in createHighlightsStore.js
// and lib/ledger/highlights.js, which tests load without bindings.
import {
  GetHighlights,
  ResetHighlights,
  SaveHighlights,
} from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../lib/service/index.js";
import { createHighlightsStore } from "./createHighlightsStore.js";
import { createHighlightsApi } from "./highlightsApi.js";
import { projectData } from "./projectData.js";
import { loadSignals } from "../lib/openProgress.js";

export const highlightsStore = createHighlightsStore(
  createHighlightsApi(service, {
    getHighlights: () => GetHighlights(),
    saveHighlights: (list) => SaveHighlights(list),
    resetHighlights: () => ResetHighlights(),
  }),
);

projectData.register("highlights", {
  signal: loadSignals.traffic,
  clear: highlightsStore.clear,
  load: highlightsStore.loadProject,
  resync: highlightsStore.resync,
});

service.on("client_setting.updated", highlightsStore.onSettingUpdated);
service.on("client_setting.deleted", highlightsStore.onSettingDeleted);

/** The effective palette; see effectivePalette. */
export const highlightPalette = highlightsStore.palette;

export const readHighlights = highlightsStore.readApp;
/** Saves all 8 app highlights; resolves to the saved list or rejects. */
export const saveHighlights = highlightsStore.save;
export const resetHighlights = highlightsStore.reset;
/** Renames highlight n: (n, label, { allProjects }). */
export const renameHighlight = highlightsStore.rename;
