// The app's waypoints over the service client (createWaypointStore.js),
// loaded with the project and kept current by the stream's waypoint events.
import { SetUnsavedWaypointEdits } from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { service } from "../lib/service/index.js";
import { loadSignals } from "../lib/openProgress.js";
import { select } from "../lib/storeSelect.js";
import { createWaypointStore } from "./createWaypointStore.js";
import { projectData } from "./projectData.js";

/** Settings' waypoints: hosts text, active items, remote revision, dirty flag, and saveText. */
export const waypoints = createWaypointStore(service);

projectData.register("waypoints", {
  signal: loadSignals.waypoints,
  clear: waypoints.clear,
  load: waypoints.load,
  defer: "demand",
});

for (const name of ["waypoint.added", "waypoint.updated", "waypoint.removed"]) {
  service.on(name, waypoints.onChanged);
}

/**
 * Keeps Go informed of whether Settings → Waypoints holds unsaved edits in
 * this window, so project switching, window close, and quit prompt first.
 * Returns the unsubscribe function.
 */
export function reportUnsavedWaypointEdits() {
  return select(waypoints, (state) => Boolean(state.dirty)).subscribe((unsaved) => {
    SetUnsavedWaypointEdits(unsaved).catch((err) =>
      console.error("reporting unsaved Waypoints edits:", err),
    );
  });
}
