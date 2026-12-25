package main

import (
	"slices"
	"strings"
	"testing"
)

// openWindows returns ids of the windows open on windows.
func openWindows(windows *fakeWindows) []uint {
	var ids []uint
	for _, w := range windows.list() {
		ids = append(ids, w.ID)
	}
	return ids
}

func TestClosingOneOfTwoWindowsAsksOnlyAboutItsOwnDrafts(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.SetUnsavedDraftCount(from(first), 1)
	app.SetUnsavedDraftCount(from(second), 3)
	app.SetUnsavedLogbookEdits(from(second), true)
	dialog := withDialog(app, "Cancel")
	quit := recordQuits(app)

	windows.close(first)

	if len(dialog.asked) != 1 {
		t.Fatalf("wanted one question, got %+v", dialog.asked)
	}
	message := dialog.asked[0].Message
	if !strings.Contains(message, "1 launchpad has an unsaved draft") || strings.Contains(message, "Logbook") {
		t.Fatalf("wanted only the first window's draft named, got %q", message)
	}
	if got := openWindows(windows); !slices.Equal(got, []uint{first, second}) {
		t.Fatalf("wanted Cancel to keep both windows open, got %v", got)
	}

	dialog.answer = "Close Window"
	windows.close(first)

	if got := openWindows(windows); !slices.Equal(got, []uint{second}) {
		t.Fatalf("wanted only the first window closed, got %v", got)
	}
	if len(quit) != 0 {
		t.Fatal("wanted closing one of two windows not to quit")
	}
}

func TestClosingAWindowWithoutWorkClosesItWithoutAsking(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.SetUnsavedDraftCount(from(second), 2)
	dialog := withDialog(app, "Cancel")
	quit := recordQuits(app)

	windows.close(first)

	if len(dialog.asked) != 0 || len(quit) != 0 {
		t.Fatalf("wanted no question and no quit, got %+v and %d quits", dialog.asked, len(quit))
	}
	if got := openWindows(windows); !slices.Equal(got, []uint{second}) {
		t.Fatalf("wanted the first window closed, got %v", got)
	}
}

// answerArmoryCancels makes each window's page cancel its Armory runs when
// asked, as the frontend does.
func answerArmoryCancels(app *App, windows *fakeWindows) {
	windows.onSend = func(e sentEvent) {
		if e.name != cancelArmoryRunsEvent {
			return
		}
		go func() {
			app.SetActiveArmoryRunCount(from(e.window), 0)
			app.ArmoryRunsCancelled(from(e.window), "")
		}()
	}
}

func TestClosingAWindowCancelsOnlyItsOwnArmoryRuns(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.SetActiveArmoryRunCount(from(first), 1)
	app.SetActiveArmoryRunCount(from(second), 2)
	answerArmoryCancels(app, windows)
	dialog := withDialog(app, "Close Window")

	windows.close(first)

	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "Armory runs") {
		t.Fatalf("wanted the first window's runs named, got %+v", dialog.asked)
	}
	cancels := windows.sentNamed(cancelArmoryRunsEvent)
	if len(cancels) != 1 || cancels[0].window != first {
		t.Fatalf("wanted the cancel sent to the first window only, got %+v", cancels)
	}
	if got := openWindows(windows); !slices.Equal(got, []uint{second}) {
		t.Fatalf("wanted the first window closed, got %v", got)
	}
	// The second window's runs are still there to ask about.
	if !app.hasWorkToLose() {
		t.Fatal("wanted the second window's runs left running")
	}
}

func TestAWindowStaysOpenWhenItsRunsWontCancel(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.SetActiveArmoryRunCount(from(first), 1)
	windows.onSend = func(e sentEvent) {
		go app.ArmoryRunsCancelled(from(e.window), "a run would not stop")
	}
	dialog := withDialog(app, "Close Window")

	windows.close(first)

	if got := openWindows(windows); !slices.Equal(got, []uint{first, second}) {
		t.Fatalf("wanted both windows open when Close Anyway is not chosen, got %v", got)
	}
	if len(dialog.asked) != 2 || !strings.Contains(dialog.asked[1].Message, "a run would not stop") {
		t.Fatalf("wanted a second dialog naming the failure, got %+v", dialog.asked)
	}

	answers := []string{"Close Window", "Close Anyway"}
	app.messageDialog = func(o messageDialogOptions) (string, error) {
		a := answers[0]
		answers = answers[1:]
		return a, nil
	}
	windows.close(first)
	if got := openWindows(windows); !slices.Equal(got, []uint{second}) {
		t.Fatalf("wanted Close Anyway to close the window, got %v", got)
	}
}

func TestClosingTheLastWindowQuitsAskingAsQuittingDoes(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.SetUnsavedDraftCount(from(second), 2)
	dialog := withDialog(app, "Close Marasi")
	quit := recordQuits(app)

	windows.close(first)
	windows.close(second)

	if len(dialog.asked) != 1 || dialog.asked[0].Title != "Close Marasi" ||
		!strings.Contains(dialog.asked[0].Message, "2 launchpads have unsaved drafts") {
		t.Fatalf("wanted the quit's question, got %+v", dialog.asked)
	}
	if len(quit) != 1 {
		t.Fatalf("wanted closing the last window to quit, got %d quits", len(quit))
	}
	// The quit closes the window itself, which goes ahead without asking.
	windows.close(second)
	if got := openWindows(windows); len(got) != 0 || len(dialog.asked) != 1 {
		t.Fatalf("wanted the quit's close to go ahead, got %v open and %d questions", got, len(dialog.asked))
	}
}

func TestASwitchOrFollowAsksOnlyAboutTheCallingWindow(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.SetUnsavedDraftCount(from(first), 1)
	app.SetActiveArmoryRunCount(from(second), 1)
	app.SetOpenToolDocuments(from(second), "drawing", 1)
	answerArmoryCancels(app, windows)
	dialog := withDialog(app, "Switch Project")

	if ok, err := app.ConfirmProjectSwitch(from(first)); !ok || err != nil {
		t.Fatalf("wanted the switch to go ahead, got %v, %v", ok, err)
	}
	if len(dialog.asked) != 1 {
		t.Fatalf("wanted one question, got %+v", dialog.asked)
	}
	message := dialog.asked[0].Message
	if !strings.Contains(message, "1 launchpad has an unsaved draft") || strings.Contains(message, "Armory") || strings.Contains(message, "drawing") {
		t.Fatalf("wanted only the first window's draft named, got %q", message)
	}
	if cancels := windows.sentNamed(cancelArmoryRunsEvent); len(cancels) != 0 {
		t.Fatalf("wanted the second window's runs left alone, got %+v", cancels)
	}

	dialog.answer = "Load acme"
	if ok, err := app.ConfirmFollowProject(from(second), "acme"); !ok || err != nil {
		t.Fatalf("wanted the follow to go ahead, got %v, %v", ok, err)
	}
	message = dialog.asked[1].Message
	if strings.Contains(message, "launchpad") || !strings.Contains(message, "Armory runs") {
		t.Fatalf("wanted only the second window's work named, got %q", message)
	}
	cancels := windows.sentNamed(cancelArmoryRunsEvent)
	if len(cancels) != 1 || cancels[0].window != second {
		t.Fatalf("wanted the cancel sent to the second window only, got %+v", cancels)
	}
}

// ownerAppWithTwoWindows is ownerApp with two windows, the first used last,
// each with an unsaved draft and an active Armory run. Pages cancel their
// runs when asked, and the quit question is answered with answer.
func ownerAppWithTwoWindows(t *testing.T, cli *fakeCLI, answer string) (*App, *fakeWindows, uint, uint) {
	t.Helper()
	app := ownerApp(t, cli)
	setWhenQuitting(t, app, whenQuittingAsk)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	windows.focus(second)
	windows.focus(first)
	for _, id := range []uint{first, second} {
		app.SetUnsavedDraftCount(from(id), 1)
		app.SetActiveArmoryRunCount(from(id), 1)
	}
	windows.onSend = func(e sentEvent) {
		switch e.name {
		case cancelArmoryRunsEvent:
			go func() {
				app.SetActiveArmoryRunCount(from(e.window), 0)
				app.ArmoryRunsCancelled(from(e.window), "")
			}()
		case quitQuestionEvent:
			go app.AnswerQuitQuestion(from(e.window), answer, false)
		}
	}
	return app, windows, first, second
}

func TestQuittingAsksOnceAboutEveryWindowAndOneWindowAsksTheQuitQuestion(t *testing.T) {
	cli := &fakeCLI{}
	app, windows, first, second := ownerAppWithTwoWindows(t, cli, quitAnswerStop)
	dialog := withDialog(app, "Close Marasi")
	quit := recordQuits(app)

	if app.shouldQuit() {
		t.Fatal("wanted the quit held for the questions")
	}
	waitForQuit(t, quit)
	app.ServiceShutdown()

	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "2 launchpads have unsaved drafts") {
		t.Fatalf("wanted one question naming both windows' drafts, got %+v", dialog.asked)
	}
	cancels := windows.sentNamed(cancelArmoryRunsEvent)
	if len(cancels) != 2 || cancels[0].window == cancels[1].window {
		t.Fatalf("wanted the runs cancelled in both windows, got %+v", cancels)
	}
	questions := windows.sentNamed(quitQuestionEvent)
	if len(questions) != 1 || questions[0].window != first {
		t.Fatalf("wanted the quit question sent to the window used last (%d) only, got %+v (other window %d)", first, questions, second)
	}
	if cli.stops() != 1 {
		t.Fatalf("wanted Stop to stop the owned run once at quit, got %d stops", cli.stops())
	}
}

func TestCancellingTheQuitLeavesEveryWindowAndItsWork(t *testing.T) {
	for name, setup := range map[string]struct{ dialog, question string }{
		"unsaved work":  {dialog: "Cancel", question: quitAnswerStop},
		"quit question": {dialog: "Close Marasi", question: quitAnswerCancel},
	} {
		t.Run(name, func(t *testing.T) {
			cli := &fakeCLI{}
			app, windows, first, second := ownerAppWithTwoWindows(t, cli, setup.question)
			dialog := withDialog(app, setup.dialog)
			quit := recordQuits(app)
			// Nothing is cancelled before the quit question answers.
			app.SetActiveArmoryRunCount(from(first), 0)
			app.SetActiveArmoryRunCount(from(second), 0)

			if app.shouldQuit() {
				t.Fatal("wanted the quit held for the questions")
			}
			waitUntilAnswered(t, app)

			if len(quit) != 0 || cli.stops() != 0 {
				t.Fatalf("wanted no quit and no stop, got %d quits, %d stops", len(quit), cli.stops())
			}
			if got := openWindows(windows); !slices.Equal(got, []uint{first, second}) {
				t.Fatalf("wanted both windows open, got %v", got)
			}
			dialog.answer = "Cancel"
			if prevent := app.beforeClose(); !prevent || !strings.Contains(dialog.asked[len(dialog.asked)-1].Message, "2 launchpads have unsaved drafts") {
				t.Fatalf("wanted both windows' drafts still there, got %+v", dialog.asked)
			}
		})
	}
}

func TestClosingAWindowNeverStopsAnOwnedRun(t *testing.T) {
	cli := &fakeCLI{}
	app := ownerApp(t, cli)
	setWhenQuitting(t, app, whenQuittingStop)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	quit := recordQuits(app)

	windows.close(first)

	if cli.stops() != 0 || len(quit) != 0 || len(windows.sentNamed(quitQuestionEvent)) != 0 {
		t.Fatalf("wanted closing one window not to quit or stop, got %d stops, %d quits", cli.stops(), len(quit))
	}
	if got := openWindows(windows); !slices.Equal(got, []uint{second}) {
		t.Fatalf("wanted the second window left open, got %v", got)
	}
}
