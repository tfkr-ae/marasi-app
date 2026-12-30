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

	confirmed, err := app.ConfirmProjectSwitch(from(1), 0)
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

	confirmed, err := app.ConfirmProjectSwitch(from(1), 0)
	if err != nil || !confirmed || len(dialog.asked) != 0 {
		t.Fatalf("wanted the switch to go ahead without asking, got %v %v %v", confirmed, err, dialog.asked)
	}
}

func TestSwitchProjectOverOpenWebSocketsWarnsSingularAndPlural(t *testing.T) {
	t.Run("one open WebSocket", func(t *testing.T) {
		app := newTestApp(t)
		dialog := withDialog(app, "Cancel")

		confirmed, err := app.ConfirmProjectSwitch(from(1), 1)
		if err != nil || confirmed {
			t.Fatalf("wanted switch cancelled, got confirmed=%v err=%v", confirmed, err)
		}
		if len(dialog.asked) != 1 {
			t.Fatalf("wanted one dialog, got %d", len(dialog.asked))
		}
		want := "Switch Project will close 1 open WebSocket. Continue?"
		if dialog.asked[0].Message != want {
			t.Fatalf("message\n got %q\nwant %q", dialog.asked[0].Message, want)
		}
		if dialog.asked[0].Title != "Switch Project" || strings.Join(dialog.asked[0].Buttons, ",") != "Cancel,Switch Project" {
			t.Fatalf("unexpected dialog options: %+v", dialog.asked[0])
		}
	})

	t.Run("multiple open WebSockets", func(t *testing.T) {
		app := newTestApp(t)
		dialog := withDialog(app, "Switch Project")

		confirmed, err := app.ConfirmProjectSwitch(from(1), 2)
		if err != nil || !confirmed {
			t.Fatalf("wanted switch confirmed, got confirmed=%v err=%v", confirmed, err)
		}
		want := "Switch Project will close 2 open WebSockets. Continue?"
		if len(dialog.asked) != 1 || dialog.asked[0].Message != want {
			t.Fatalf("wanted %q, got %+v", want, dialog.asked)
		}
	})

	t.Run("zero or negative open WebSockets does not ask", func(t *testing.T) {
		app := newTestApp(t)
		dialog := withDialog(app, "Cancel")

		for _, count := range []int{0, -1} {
			confirmed, err := app.ConfirmProjectSwitch(from(1), count)
			if err != nil || !confirmed || len(dialog.asked) != 0 {
				t.Fatalf("count=%d: wanted switch without dialog, got confirmed=%v err=%v asked=%+v", count, confirmed, err, dialog.asked)
			}
		}
	})
}

func TestServiceRestartOverOpenWebSocketsWarnsWithRestartAction(t *testing.T) {
	app := newTestApp(t)
	dialog := withDialog(app, "Cancel")

	confirmed, err := app.ConfirmServiceRestart(from(1), 2)
	if err != nil || confirmed {
		t.Fatalf("wanted restart cancelled, got confirmed=%v err=%v", confirmed, err)
	}
	want := "Restart Marasi will close 2 open WebSockets. Continue?"
	if len(dialog.asked) != 1 || dialog.asked[0].Message != want || dialog.asked[0].Title != "Restart Marasi" {
		t.Fatalf("wanted Restart Marasi dialog %q, got %+v", want, dialog.asked)
	}

	dialog.answer = "Restart Marasi"
	confirmed, err = app.ConfirmServiceRestart(from(1), 1)
	if err != nil || !confirmed {
		t.Fatalf("wanted restart confirmed, got confirmed=%v err=%v", confirmed, err)
	}
	wantSingle := "Restart Marasi will close 1 open WebSocket. Continue?"
	if len(dialog.asked) != 2 || dialog.asked[1].Message != wantSingle {
		t.Fatalf("wanted %q, got %+v", wantSingle, dialog.asked)
	}

	if confirmed, err := app.ConfirmServiceRestart(from(1), 0); err != nil || !confirmed || len(dialog.asked) != 2 {
		t.Fatalf("wanted restart with zero work/WebSockets to skip dialog, got confirmed=%v err=%v asked=%d", confirmed, err, len(dialog.asked))
	}
}
