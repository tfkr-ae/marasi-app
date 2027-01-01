// Pure live-sync and status helpers for Settings → Waypoints.
import { normalizeWaypointText } from "./hosts.js";

/** Reports whether the editor's working text differs from the project's saved text. */
export function isDraftDirty(draftText, savedText) {
  return normalizeWaypointText(draftText) !== normalizeWaypointText(savedText);
}

/**
 * Reconciles the Waypoints editor's local draft state with the store's latest
 * `{ text, loaded, remoteRevision }` snapshot.
 *
 * - Before initial load (or after project-switch `clear()`), resets to clean.
 * - On initial load, populates `draftText` with the project's saved text.
 * - On incoming `waypoint.*` updates (`remoteRevision` advanced):
 *   - If clean (or matching the incoming text), updates `draftText` immediately.
 *   - If saving is in flight, ignores the echo without raising a banner.
 *   - If dirty and diverging, preserves `draftText` and sets `changedElsewhere`.
 */
export function reconcileWaypointSync(
  state,
  { text = "", loaded = false, remoteRevision = 0, saving = false },
) {
  if (!loaded) {
    if (!state.initialized && state.draftText === "" && !state.changedElsewhere && state.lastRemoteRevision === 0) {
      return state;
    }
    return {
      initialized: false,
      draftText: "",
      syncedSavedText: "",
      lastRemoteRevision: 0,
      changedElsewhere: false,
    };
  }

  if (!state.initialized) {
    return {
      initialized: true,
      draftText: text,
      syncedSavedText: text,
      lastRemoteRevision: remoteRevision,
      changedElsewhere: false,
    };
  }

  if (remoteRevision !== state.lastRemoteRevision) {
    if (saving) {
      return {
        ...state,
        syncedSavedText: text,
        lastRemoteRevision: remoteRevision,
      };
    }
    const wasDirty = isDraftDirty(state.draftText, state.syncedSavedText);
    if (!wasDirty || !isDraftDirty(state.draftText, text)) {
      return {
        ...state,
        draftText: text,
        syncedSavedText: text,
        lastRemoteRevision: remoteRevision,
        changedElsewhere: false,
      };
    }
    return {
      ...state,
      syncedSavedText: text,
      lastRemoteRevision: remoteRevision,
      changedElsewhere: true,
    };
  }

  // Own saveText updated `text` without bumping remoteRevision: sync baseline.
  if (text !== state.syncedSavedText) {
    const wasDirty = isDraftDirty(state.draftText, state.syncedSavedText);
    return {
      ...state,
      draftText: wasDirty ? state.draftText : text,
      syncedSavedText: text,
      changedElsewhere: wasDirty ? state.changedElsewhere : false,
    };
  }

  return state;
}

/** Human-readable count for the Settings → Waypoints status line. */
export function activeWaypointCountLabel(count) {
  return count === 1 ? "1 active waypoint" : `${count} active waypoints`;
}

/** Formats one `{ line, message }` validation error for display. */
export function formatWaypointError(error) {
  if (!error) return "";
  return error.line > 0 ? `Line ${error.line}: ${error.message}` : error.message;
}
