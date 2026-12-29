// App-wide Workshop Rigs authoring store: binds createWorkshopRigsStore to
// extensionsStore, interfaceApprovals, Go's SaveFileAs, SSE rig.* events,
// projectData clear, and Go's SetUnsavedWorkshopEdits guard.
import { SaveFileAs, SetUnsavedWorkshopEdits } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../lib/service/index.js";
import { select } from "../lib/storeSelect.js";
import { createWorkshopRigsStore } from "./createWorkshopRigsStore.js";
import { extensionsStore } from "./extensionsStore.js";
import { interfaceApprovals } from "./interfaceApprovalsStore.js";
import { interfacesAllowed } from "./interfacesAllowedStore.js";
import { projectData } from "./projectData.js";

export const workshopRigsStore = createWorkshopRigsStore({
  extensions: extensionsStore,
  interfaceApprovals,
  interfacesAllowed,
  saveFileAs: SaveFileAs,
});

projectData.register("workshopRigs", {
  clear: () => workshopRigsStore.clear(),
  load: () => Promise.resolve(),
  resync: () => workshopRigsStore.resync(),
});

for (const name of ["rig.added", "rig.updated", "rig.enabled"]) {
  service.on(name, (event) => {
    workshopRigsStore.onRigChanged(event).catch((err) => {
      console.error("Syncing Workshop rig after event failed:", err);
    });
  });
}
service.on("rig.removed", (event) => workshopRigsStore.onRigRemoved(event));

/**
 * Keeps Go informed of how many rigs in this window hold unsaved Workshop
 * edits, so project switching, window close, and quit prompt first.
 * Returns the unsubscribe function.
 */
export function reportUnsavedWorkshopEdits() {
  return select(workshopRigsStore, (s) => s.dirtyCount).subscribe((count) => {
    SetUnsavedWorkshopEdits(count).catch((err) =>
      console.error("reporting unsaved Workshop edits:", err),
    );
  });
}
