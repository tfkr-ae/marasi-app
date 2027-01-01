// Recovery policy when an interface's native renderer process terminates.
// Auto-reloads once when visible (or defers until next visit / foreground
// resume when hidden or backgrounded), and falls back to the manual Reload UI
// if a second consecutive termination happens within `windowMs`.

/** Window within which a second consecutive termination counts as a crash loop. */
export const CRASH_LOOP_WINDOW_MS = 15_000;

/**
 * Tracks renderer-process terminations for one mounted interface page.
 */
export function createTerminationRecovery({ now = () => Date.now(), windowMs = CRASH_LOOP_WINDOW_MS } = {}) {
  let pendingReload = false;
  let lastRecoveryAt = null;

  return {
    /** Whether a deferred reload is waiting for the interface to become visible. */
    isPending: () => pendingReload,

    /**
     * Handles a renderer-process termination.
     * Returns `"reload"` (reload immediately), `"defer"` (wait until visible),
     * or `"stop"` (crash loop detected; show the manual Reload UI).
     */
    onTerminated({ visible }) {
      const at = now();
      if (lastRecoveryAt !== null && at - lastRecoveryAt <= windowMs) {
        pendingReload = false;
        return "stop";
      }
      if (visible) {
        pendingReload = false;
        lastRecoveryAt = at;
        return "reload";
      }
      pendingReload = true;
      return "defer";
    },

    /**
     * Called when the interface becomes visible (active and app foregrounded).
     * Returns `true` if a deferred reload should start now.
     */
    onVisible() {
      if (!pendingReload) return false;
      pendingReload = false;
      lastRecoveryAt = now();
      return true;
    },

    /** Clears crash-loop and deferred state on an explicit user reload. */
    reset() {
      pendingReload = false;
      lastRecoveryAt = null;
    },
  };
}
