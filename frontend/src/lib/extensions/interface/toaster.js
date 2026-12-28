// An interface's toasts, all of them: it has one at a time, and a newer one
// replaces it, at most every NEXT_TOAST_MS, as an extension's notifications do.
import { NEXT_TOAST_MS } from "../../../stores/createExtensionNotifications.js";

/** Something to give lib/toasts.js in place of `toastStore`. `stop()` drops what waits. */
export function createToaster(toastStore) {
  let shown = null;
  let next = null;
  let timer = null;
  let stopped = false;

  function show() {
    const settings = next;
    next = null;
    if (shown) toastStore.close(shown);
    shown = toastStore.trigger({
      ...settings,
      callback(change) {
        settings.callback?.(change);
        if (change.status === "closed" && change.id === shown) shown = null;
      },
    });
    timer = setTimeout(() => {
      timer = null;
      if (next) show();
    }, NEXT_TOAST_MS);
  }
  return {
    trigger(settings) {
      if (stopped) return;
      next = settings;
      if (!timer) show();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
