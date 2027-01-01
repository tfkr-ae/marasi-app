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

test("reconcileWaypointSync does not raise changedElsewhere when remote echo arrives mid-save", () => {
  const state = {
    initialized: true,
    draftText: "10.0.0.8 new.internal\n",
    syncedSavedText: "10.0.0.5 app.internal\n",
    lastRemoteRevision: 0,
    changedElsewhere: false,
  };
  const next = reconcileWaypointSync(state, {
    text: "10.0.0.8 new.internal\n",
    loaded: true,
    remoteRevision: 1,
    saving: true,
  });
  assert.equal(next.changedElsewhere, false);
  assert.equal(next.draftText, "10.0.0.8 new.internal\n");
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
