// The toasts for the event stream: a warning when it drops from connected
// (or "Restarting" when the service announced a restart), which stays until
// it is back, then a short "Reconnected" one; and a failed restart's error. Feed it each
// connection state (createConnectionStore.js):
//
//   const update = createConnectionToasts(toastStore);
//   connectionStore.subscribe(update);

import { toastDone, toastError, toastSuccess, toastWarning } from "./toasts.js";

export function createConnectionToasts(toastStore) {
  let previous = null;
  let dropped = null;
  let restartError = null;

  return function update(state) {
    const { phase } = state;
    const name = state.connection?.name ?? "Marasi";
    if (phase === "reconnecting" && previous === "connected") {
      // A restart the service announced is expected; a dropped stream is not.
      dropped = state.restarting
        ? toastDone(toastStore, `Restarting ${name}…`, { sticky: true })
        : toastWarning(toastStore, `Lost connection to ${name}. Reconnecting…`, { sticky: true });
    } else if (previous === "reconnecting" && phase !== "reconnecting") {
      if (dropped !== null) toastStore.close(dropped);
      dropped = null;
      if (phase === "connected" || phase === "project-changed") {
        toastSuccess(toastStore, `Reconnected to ${name}`);
      }
    }
    if (state.restartError && state.restartError !== restartError) {
      toastError(toastStore, `Restart failed: ${state.restartError}`);
    }
    restartError = state.restartError ?? null;
    previous = phase;
  };
}
