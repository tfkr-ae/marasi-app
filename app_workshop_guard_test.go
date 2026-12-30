package main

import (
	"strings"
	"testing"
)

func TestQuitWithOneUnsavedWorkshopRigAsksInTheSingular(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedWorkshopEdits(from(1), 1)
	dialog := withDialog(app, "Cancel")

	if prevent := app.beforeClose(); !prevent {
		t.Fatal("wanted cancelling the dialog to keep Marasi open")
	}
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "1 rig has unsaved Workshop edits") {
		t.Fatalf("wanted one dialog naming the unsaved Workshop rig, got %v", dialog.asked)
	}
}

func TestProjectSwitchWithMultipleUnsavedWorkshopRigsAsksInThePlural(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedWorkshopEdits(from(1), 3)
	dialog := withDialog(app, "Cancel")

	confirmed, err := app.ConfirmProjectSwitch(from(1), 0)
	if err != nil || confirmed {
		t.Fatalf("wanted switch cancelled, got confirmed=%v err=%v", confirmed, err)
	}
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "3 rigs have unsaved Workshop edits") {
		t.Fatalf("wanted plural Workshop edits message, got %v", dialog.asked)
	}
}

func TestClearingUnsavedWorkshopEditsNeverAsks(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedWorkshopEdits(from(1), 2)
	app.SetUnsavedWorkshopEdits(from(1), 0)
	dialog := withDialog(app, "Cancel")

	if app.hasWorkToLose() {
		t.Fatal("wanted no work to lose once Workshop edits are saved")
	}
	if confirmed, _ := app.ConfirmProjectSwitch(from(1), 0); !confirmed || len(dialog.asked) != 0 {
		t.Fatalf("wanted the switch without asking, got %v and %d dialogs", confirmed, len(dialog.asked))
	}
}

func TestWindowCloseOnlyChecksClosingWindowWorkshopEdits(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first := windows.open(WindowSpec{})
	second := windows.open(WindowSpec{})
	app.SetUnsavedWorkshopEdits(from(second), 1)
	dialog := withDialog(app, "Cancel")

	// Closing the first window (which has no unsaved Workshop edits) should not ask.
	if confirmed, err := app.confirmLosingWindowWork(first, "Close Window", 0); err != nil || !confirmed || len(dialog.asked) != 0 {
		t.Fatalf("wanted first window to close without asking, got confirmed=%v err=%v dialogs=%d", confirmed, err, len(dialog.asked))
	}
	// Closing the second window asks about its unsaved Workshop edits.
	if confirmed, err := app.confirmLosingWindowWork(second, "Close Window", 0); err != nil || confirmed || len(dialog.asked) != 1 {
		t.Fatalf("wanted second window close to ask, got confirmed=%v err=%v dialogs=%d", confirmed, err, len(dialog.asked))
	}
}
