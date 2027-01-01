package main

import (
	"strings"
	"testing"
)

func TestQuitWithUnsavedWaypointEditsAsksFirst(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedWaypointEdits(from(1), true)
	dialog := withDialog(app, "Cancel")

	if prevent := app.beforeClose(); !prevent {
		t.Fatal("wanted cancelling the dialog to keep Marasi open")
	}
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "Waypoints has unsaved edits") {
		t.Fatalf("wanted one dialog naming unsaved Waypoints edits, got %v", dialog.asked)
	}
}

func TestProjectSwitchWithUnsavedWaypointEditsAsksFirst(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedWaypointEdits(from(1), true)
	dialog := withDialog(app, "Cancel")

	confirmed, err := app.ConfirmProjectSwitch(from(1), 0)
	if err != nil || confirmed {
		t.Fatalf("wanted switch cancelled, got confirmed=%v err=%v", confirmed, err)
	}
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "Waypoints has unsaved edits") {
		t.Fatalf("wanted Waypoints edits message, got %v", dialog.asked)
	}
}

func TestClearingUnsavedWaypointEditsNeverAsks(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedWaypointEdits(from(1), true)
	app.SetUnsavedWaypointEdits(from(1), false)
	dialog := withDialog(app, "Cancel")

	if app.hasWorkToLose() {
		t.Fatal("wanted no work to lose once Waypoints edits are cleared")
	}
	if confirmed, _ := app.ConfirmProjectSwitch(from(1), 0); !confirmed || len(dialog.asked) != 0 {
		t.Fatalf("wanted switch without asking, got %v and %d dialogs", confirmed, len(dialog.asked))
	}
}

func TestWindowCloseOnlyChecksClosingWindowWaypointEdits(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first := windows.open(WindowSpec{})
	second := windows.open(WindowSpec{})
	app.SetUnsavedWaypointEdits(from(second), true)
	dialog := withDialog(app, "Cancel")

	if confirmed, err := app.confirmLosingWindowWork(first, "Close Window", 0); err != nil || !confirmed || len(dialog.asked) != 0 {
		t.Fatalf("wanted first window to close without asking, got confirmed=%v err=%v dialogs=%d", confirmed, err, len(dialog.asked))
	}
	if confirmed, err := app.confirmLosingWindowWork(second, "Close Window", 0); err != nil || confirmed || len(dialog.asked) != 1 {
		t.Fatalf("wanted second window close to ask, got confirmed=%v err=%v dialogs=%d", confirmed, err, len(dialog.asked))
	}
}
