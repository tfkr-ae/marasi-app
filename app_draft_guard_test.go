package main

import (
	"strings"
	"testing"

)

// fakeDialog answers every message dialog with answer and records what was asked.
type fakeDialog struct {
	answer string
	asked  []messageDialogOptions
}

func (d *fakeDialog) show(options messageDialogOptions) (string, error) {
	d.asked = append(d.asked, options)
	return d.answer, nil
}

func withDialog(app *App, answer string) *fakeDialog {
	dialog := &fakeDialog{answer: answer}
	app.messageDialog = dialog.show
	return dialog
}

func TestSwitchProjectOverUnsavedDraftsCanBeCancelled(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedDraftCount(from(1), 2)
	dialog := withDialog(app, "Cancel")

	confirmed, err := app.ConfirmProjectSwitch(from(1))
	if err != nil || confirmed {
		t.Fatalf("wanted the switch cancelled, got %v %v", confirmed, err)
	}
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "2 launchpads have unsaved drafts") {
		t.Fatalf("wanted one dialog naming the drafts, got %v", dialog.asked)
	}
}

func TestQuitOverUnsavedLogbookEditsAsks(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedLogbookEdits(from(1), true)
	dialog := withDialog(app, "Cancel")

	if !app.hasWorkToLose() {
		t.Fatal("wanted unsaved Logbook edits to count as work to lose")
	}
	if prevent := app.beforeClose(); !prevent {
		t.Fatal("wanted cancelling the dialog to keep Marasi open")
	}
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "The Logbook has unsaved edits") {
		t.Fatalf("wanted one dialog naming the Logbook edits, got %v", dialog.asked)
	}
}

func TestSavedLogbookEditsNoLongerAsk(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedLogbookEdits(from(1), true)
	app.SetUnsavedLogbookEdits(from(1), false)
	dialog := withDialog(app, "Cancel")

	confirmed, err := app.ConfirmProjectSwitch(from(1))
	if err != nil || !confirmed || len(dialog.asked) != 0 {
		t.Fatalf("wanted the switch to go ahead without asking, got %v %v %v", confirmed, err, dialog.asked)
	}
}
