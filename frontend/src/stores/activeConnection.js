// What the connection store says of the active connection, which it keeps
// current. Its own module so stores the connection
// store imports (projectStore.js) can read it without an import cycle.
import { writable } from "svelte/store";

/** Its id: "local" or a saved remote's. */
export const activeConnectionId = writable("local");

/**
 * Where it leads, for work that outlasts a reconnect: `where` names the
 * service instance, the same after a reconnect, and `returning` is whether
 * the app is on its way back to the project it had open there.
 */
export const activeInstance = writable({ where: "local", returning: false });

const RETURNING = new Set(["starting", "connecting", "reconnecting"]);

/** activeInstance's value for the connection store's `state`. */
export function instanceOf({ connection, phase, project, pendingProject }) {
  return {
    where: [connection.id, connection.url].filter(Boolean).join(" "),
    // A restarted service loads its project in full, once that is agreed to.
    returning: RETURNING.has(phase) || (phase === "project-changed" && pendingProject === project),
  };
}
