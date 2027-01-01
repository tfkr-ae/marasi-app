// CodeMirror 6 extensions and clean/dirty live-sync logic for Settings → Waypoints.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorView } from "@codemirror/view";
import {
  buildWaypointsEditorState,
  createWaypointsCompartments,
  errorLineDecorations,
  waypointsCompartmentValues,
} from "./editorExtensions.js";
import {
  activeWaypointCountLabel,
  applyDraftEdit,
  applySaveSuccess,
  formatWaypointError,
  isDraftDirty,
  reconcileWaypointSync,
} from "./editorSync.js";

test("buildWaypointsEditorState creates a valid state in light and dark mode with error line decorations", () => {
  const compartments = createWaypointsCompartments();
  for (const light of [false, true]) {
    const values = waypointsCompartmentValues({ light, errorLines: [2, 99] });
    const state = buildWaypointsEditorState({
      doc: "# comment\n10.0.0.5\n10.0.0.6 app.internal",
      compartments,
      values,
    });
    assert.equal(state.doc.lines, 3);
    // Collect static state-computed line decorations (skip view-plugin functions).
    const decos = [];
    for (const provider of state.facet(EditorView.decorations)) {
      if (typeof provider === "function" || typeof provider?.between !== "function") continue;
      provider.between(0, state.doc.length, (from, _to, deco) => {
        if (deco.spec.class === "cm-waypoint-error-line") {
          decos.push({ line: state.doc.lineAt(from).number, cls: deco.spec.class });
        }
      });
    }
    assert.deepEqual(decos, [{ line: 2, cls: "cm-waypoint-error-line" }]);
  }
});

test("errorLineDecorations returns empty extension when there are no valid error lines", () => {
  assert.deepEqual(errorLineDecorations([]), []);
  assert.deepEqual(errorLineDecorations([0, -1, null]), []);
});

test("reconcileWaypointSync initializes on first load and resets on project clear", () => {
  let state = {
    initialized: false,
    draftText: "",
    syncedSavedText: "",
    lastRemoteRevision: 0,
    changedElsewhere: false,
  };

  // Before load completes, stay uninitialized.
  state = reconcileWaypointSync(state, { text: "", loaded: false, remoteRevision: 0, saving: false });
  assert.equal(state.initialized, false);

  // First load populates draftText cleanly.
  state = reconcileWaypointSync(state, {
    text: "10.0.0.5 app.internal\n",
    loaded: true,
    remoteRevision: 0,
    saving: false,
  });
  assert.equal(state.initialized, true);
  assert.equal(state.draftText, "10.0.0.5 app.internal\n");
  assert.equal(state.changedElsewhere, false);

  // Project switch clears loaded -> editor resets for the next project.
  state = reconcileWaypointSync(
    { ...state, draftText: "dirty draft", changedElsewhere: true },
    { text: "", loaded: false, remoteRevision: 0, saving: false },
  );
  assert.equal(state.initialized, false);
  assert.equal(state.draftText, "");
  assert.equal(state.changedElsewhere, false);
});

test("reconcileWaypointSync updates immediately when clean, and preserves draft with banner when dirty", () => {
  const initial = {
    initialized: true,
    draftText: "10.0.0.5 app.internal\n",
    syncedSavedText: "10.0.0.5 app.internal\n",
    lastRemoteRevision: 0,
    changedElsewhere: false,
  };

  // Clean editor: remote update replaces draftText immediately without banner.
  const cleanNext = reconcileWaypointSync(initial, {
    text: "10.0.0.9 api.internal\n",
    loaded: true,
    remoteRevision: 1,
    saving: false,
  });
  assert.equal(cleanNext.draftText, "10.0.0.9 api.internal\n");
  assert.equal(cleanNext.changedElsewhere, false);
  assert.equal(cleanNext.lastRemoteRevision, 1);

  // Dirty editor: remote update keeps user's draft untouched and raises changedElsewhere.
  const dirty = { ...initial, draftText: "10.0.0.5 app.internal\n10.0.0.7 draft.internal\n" };
  const dirtyNext = reconcileWaypointSync(dirty, {
    text: "10.0.0.9 api.internal\n",
    loaded: true,
    remoteRevision: 1,
    saving: false,
  });
  assert.equal(dirtyNext.draftText, dirty.draftText);
  assert.equal(dirtyNext.changedElsewhere, true);
  assert.equal(dirtyNext.syncedSavedText, "10.0.0.9 api.internal\n");
});

test("reconcileWaypointSync mid-save suppresses banner for own echo but flags conflicting remote write", () => {
  const state = {
    initialized: true,
    draftText: "10.0.0.8 new.internal\n",
    syncedSavedText: "10.0.0.5 app.internal\n",
    lastRemoteRevision: 0,
    changedElsewhere: false,
  };

  // Own SSE echo matches draftText -> no Reload banner.
  const echo = reconcileWaypointSync(state, {
    text: "10.0.0.8 new.internal\n",
    loaded: true,
    remoteRevision: 1,
    saving: true,
  });
  assert.equal(echo.changedElsewhere, false);
  assert.equal(echo.draftText, "10.0.0.8 new.internal\n");
  assert.equal(echo.lastRemoteRevision, 1);

  // Different remote write while save is in flight -> raise changedElsewhere so conflicts aren't swallowed.
  const conflict = reconcileWaypointSync(state, {
    text: "10.0.0.99 other.internal\n",
    loaded: true,
    remoteRevision: 1,
    saving: true,
  });
  assert.equal(conflict.changedElsewhere, true);
  assert.equal(conflict.draftText, "10.0.0.8 new.internal\n");
  assert.equal(conflict.syncedSavedText, "10.0.0.99 other.internal\n");
  assert.equal(conflict.lastRemoteRevision, 1);
});

test("applySaveSuccess preserves newer draft edits typed while save was in flight", () => {
  const submitted = "10.0.0.8 new.internal\n";
  const savedText = "10.0.0.8 new.internal\n";

  // Unchanged during save: adopts savedText cleanly.
  const clean = applySaveSuccess(
    {
      initialized: true,
      draftText: submitted,
      syncedSavedText: "10.0.0.5 app.internal\n",
      lastRemoteRevision: 1,
      changedElsewhere: true,
    },
    { submitted, savedText, remoteRevision: 2 },
  );
  assert.equal(clean.draftText, savedText);
  assert.equal(clean.syncedSavedText, savedText);
  assert.equal(clean.lastRemoteRevision, 2);
  assert.equal(clean.changedElsewhere, false);
  assert.equal(isDraftDirty(clean.draftText, savedText), false);

  // User typed more while save was in flight: preserve newer draftText and remain dirty.
  const newerDraft = `${submitted}10.0.0.9 extra.internal\n`;
  const continued = applySaveSuccess(
    {
      initialized: true,
      draftText: newerDraft,
      syncedSavedText: "10.0.0.5 app.internal\n",
      lastRemoteRevision: 1,
      changedElsewhere: false,
    },
    { submitted, savedText, remoteRevision: 2 },
  );
  assert.equal(continued.draftText, newerDraft);
  assert.equal(continued.syncedSavedText, savedText);
  assert.equal(continued.lastRemoteRevision, 2);
  assert.equal(isDraftDirty(continued.draftText, savedText), true);
});

test("applyDraftEdit clears changedElsewhere once edits bring draft back in sync with saved text", () => {
  const savedText = "10.0.0.9 api.internal\n";
  const base = {
    initialized: true,
    draftText: "10.0.0.5 app.internal\n",
    syncedSavedText: savedText,
    lastRemoteRevision: 2,
    changedElsewhere: true,
  };

  // Still diverging -> banner remains.
  const stillDirty = applyDraftEdit(base, "10.0.0.6 app.internal\n", savedText);
  assert.equal(stillDirty.draftText, "10.0.0.6 app.internal\n");
  assert.equal(stillDirty.changedElsewhere, true);

  // Matches savedText (ignoring CRLF vs LF) -> banner clears.
  const synced = applyDraftEdit(stillDirty, "10.0.0.9 api.internal\r\n", savedText);
  assert.equal(synced.draftText, "10.0.0.9 api.internal\r\n");
  assert.equal(synced.changedElsewhere, false);
});

test("isDraftDirty ignores CRLF vs LF differences and formats counts and errors", () => {
  assert.equal(isDraftDirty("10.0.0.5 a.test\r\n", "10.0.0.5 a.test\n"), false);
  assert.equal(isDraftDirty("10.0.0.6 a.test\n", "10.0.0.5 a.test\n"), true);
  assert.equal(activeWaypointCountLabel(0), "0 active waypoints");
  assert.equal(activeWaypointCountLabel(1), "1 active waypoint");
  assert.equal(activeWaypointCountLabel(3), "3 active waypoints");
  assert.equal(formatWaypointError({ line: 2, message: "bad port" }), "Line 2: bad port");
  assert.equal(formatWaypointError({ line: 0, message: "invalid" }), "invalid");
});
