package main

import (
	"strings"
	"testing"
	"time"
)

// fakeArmoryFrontend stands in for the frontend's Armory: it reports active
// runs, and answers each cancelArmoryRunsEvent through ArmoryRunsCancelled
// with problem ("" when the runs stopped), unless silent.
type fakeArmoryFrontend struct {
	app     *App
	problem string
	silent  bool
	asked   int
}

func (f *fakeArmoryFrontend) emit(name string, _ ...any) {
	if name != cancelArmoryRunsEvent {
		return
	}
	f.asked++
	if f.silent {
		return
	}
	go func() {
		if f.problem == "" {
			f.app.SetActiveArmoryRunCount(from(1), 0)
		}
		f.app.ArmoryRunsCancelled(from(1), f.problem)
	}()
}

func appWithDraftsAndArmoryRuns(drafts int) (*App, *fakeArmoryFrontend) {
	app := &App{Config: &Config{}}
	frontend := &fakeArmoryFrontend{app: app}
	app.emitEvent = frontend.emit
	app.SetUnsavedDraftCount(from(1), drafts)
	app.SetActiveArmoryRunCount(from(1), 1)
	return app, frontend
}

func TestQuitWithDraftsAndArmoryRunsAsksOnceAboutBoth(t *testing.T) {
	app, frontend := appWithDraftsAndArmoryRuns(2)
	dialog := withDialog(app, "Cancel")

	if prevent := app.beforeClose(); !prevent {
		t.Fatal("wanted cancelling the dialog to keep Marasi open")
	}
	if len(dialog.asked) != 1 {
		t.Fatalf("wanted one dialog, got %d", len(dialog.asked))
	}
	message := dialog.asked[0].Message
	if !strings.Contains(message, "2 launchpads have unsaved drafts") || !strings.Contains(message, "Armory runs") {
		t.Fatalf("wanted drafts and Armory runs in one message, got %q", message)
	}
	if frontend.asked != 0 {
		t.Fatal("wanted the Armory run left running")
	}
}

func TestQuitStaysOpenWhenTheFrontendNeverAnswers(t *testing.T) {
	app, frontend := appWithDraftsAndArmoryRuns(0)
	frontend.silent = true
	app.armoryCancelTimeout = 20 * time.Millisecond
	withDialog(app, "Close Marasi")

	if prevent := app.beforeClose(); !prevent {
		t.Fatal("wanted Marasi kept open when no answer came")
	}
}

func TestSwitchProjectRefusedWhenTheRunsWontCancel(t *testing.T) {
	app, frontend := appWithDraftsAndArmoryRuns(0)
	frontend.problem = "POST /armory/run/r1/cancel: internal_server_error: HTTP 500"
	withDialog(app, "Switch Project")

	confirmed, err := app.ConfirmProjectSwitch(from(1), 0)
	if confirmed || err == nil || !strings.Contains(err.Error(), "internal_server_error") {
		t.Fatalf("wanted the switch refused with the frontend's problem, got %v %v", confirmed, err)
	}
}

func TestALateCancelAnswerIsIgnored(t *testing.T) {
	app := &App{}
	app.ArmoryRunsCancelled(from(1), "")
	app.SetActiveArmoryRunCount(from(1), 0)
	if app.hasWorkToLose() {
		t.Fatal("wanted nothing to lose")
	}
}

func TestQuitAndConnectionSwitchOfferForceProceedWhenArmoryCancelFails(t *testing.T) {
	app, frontend := appWithDraftsAndArmoryRuns(0)
	frontend.problem = "service unreachable"
	answers := []string{"Close Marasi", "Quit Anyway"}
	var asked []messageDialogOptions
	app.messageDialog = func(o messageDialogOptions) (string, error) {
		asked = append(asked, o)
		a := answers[0]
		answers = answers[1:]
		return a, nil
	}

	if prevent := app.beforeClose(); prevent {
		t.Fatal("wanted Quit Anyway to let Marasi quit when Armory cancel fails")
	}
	if len(asked) != 2 || !strings.Contains(asked[1].Message, "service unreachable") {
		t.Fatalf("wanted a second dialog naming the cancel failure, got %+v", asked)
	}

	app2, frontend2 := appWithDraftsAndArmoryRuns(0)
	frontend2.problem = "service unreachable"
	answers2 := []string{"Switch Connection", "Switch Anyway"}
	var asked2 []messageDialogOptions
	app2.messageDialog = func(o messageDialogOptions) (string, error) {
		asked2 = append(asked2, o)
		a := answers2[0]
		answers2 = answers2[1:]
		return a, nil
	}
	confirmed, err := app2.ConfirmConnectionSwitch(from(1))
	if !confirmed || err != nil {
		t.Fatalf("wanted Switch Anyway to let connection switch proceed, got %v %v", confirmed, err)
	}
	if len(asked2) != 2 || !strings.Contains(asked2[1].Message, "service unreachable") {
		t.Fatalf("wanted a second dialog naming the cancel failure, got %+v", asked2)
	}
}
