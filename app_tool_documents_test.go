package main

import (
	"strings"
	"testing"
	"time"
)

func TestQuitWithOneUnsavedDrawingAsksInPersistedWording(t *testing.T) {
	app := newTestApp(t)
	app.SetOpenToolDocuments(from(1), "drawing", 1)
	dialog := withDialog(app, "Cancel")

	if prevent := app.beforeClose(); !prevent {
		t.Fatal("wanted cancelling the dialog to keep Marasi open")
	}
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "1 drawing has unsaved changes") {
		t.Fatalf("wanted one dialog naming the unsaved drawing, got %v", dialog.asked)
	}
}

func TestDraftsLogbookWorkshopArmoryAndToolDocumentsShareOneDialog(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedDraftCount(from(1), 1)
	app.SetUnsavedLogbookEdits(from(1), true)
	app.SetUnsavedWorkshopEdits(from(1), 2)
	app.SetOpenToolDocuments(from(1), "drawing", 3)
	app.SetActiveArmoryRunCount(from(1), 1)
	dialog := withDialog(app, "Cancel")

	app.ConfirmProjectSwitch(from(1), 2)
	if len(dialog.asked) != 1 {
		t.Fatalf("wanted one dialog, got %d", len(dialog.asked))
	}
	message := dialog.asked[0].Message
	for _, want := range []string{
		"1 launchpad has an unsaved draft",
		"Logbook has unsaved edits",
		"2 rigs have unsaved Workshop edits",
		"3 drawings have unsaved changes",
		"Armory runs",
		"Switch Project will close 2 open WebSockets.",
	} {
		if !strings.Contains(message, want) {
			t.Fatalf("wanted %q in combined dialog, got %q", want, message)
		}
	}
}

func TestPersistedDocumentKindsAreNamedTogether(t *testing.T) {
	app := newTestApp(t)
	app.SetOpenToolDocuments(from(1), "recipe", 2)
	app.SetOpenToolDocuments(from(1), "drawing", 1)
	dialog := withDialog(app, "Cancel")

	app.ConfirmProjectSwitch(from(1), 0)
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "1 drawing and 2 recipes have unsaved changes") {
		t.Fatalf("wanted both kinds in one sentence, got %v", dialog.asked)
	}
}

func TestLegacyInMemoryFallbackPreservesMemoryWording(t *testing.T) {
	app := newTestApp(t)
	app.SetToolDocumentsMode(from(1), true)
	app.SetOpenToolDocuments(from(1), "drawing", 1)
	dialog := withDialog(app, "Cancel")

	if prevent := app.beforeClose(); !prevent {
		t.Fatal("wanted cancelling the dialog to keep Marasi open")
	}
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "1 drawing exists only in memory") {
		t.Fatalf("wanted legacy singular memory wording, got %v", dialog.asked)
	}

	app.SetOpenToolDocuments(from(1), "drawing", 2)
	app.SetOpenToolDocuments(from(1), "recipe", 1)
	app.ConfirmProjectSwitch(from(1), 0)
	if len(dialog.asked) != 2 || !strings.Contains(dialog.asked[1].Message, "2 drawings and 1 recipe exist only in memory") {
		t.Fatalf("wanted legacy plural memory wording, got %v", dialog.asked)
	}
}

func TestNoOpenDrawingsNeverAsks(t *testing.T) {
	app := newTestApp(t)
	app.SetOpenToolDocuments(from(1), "drawing", 2)
	app.SetOpenToolDocuments(from(1), "drawing", 0)
	dialog := withDialog(app, "Cancel")

	if app.hasWorkToLose() {
		t.Fatal("wanted no work to lose once the drawings are clean")
	}
	if confirmed, _ := app.ConfirmProjectSwitch(from(1), 0); !confirmed || len(dialog.asked) != 0 {
		t.Fatalf("wanted the switch without asking, got %v and %d dialogs", confirmed, len(dialog.asked))
	}
}

func TestQuitFlushesPendingToolDocumentsAndSkipsDialogWhenClean(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first := windows.open(WindowSpec{})
	app.SetOpenToolDocuments(from(first), "drawing", 1)
	app.SetPendingToolDocuments(from(first), true)
	dialog := withDialog(app, "Cancel")
	quit := recordQuits(app)

	windows.onSend = func(e sentEvent) {
		if e.name != flushToolDocumentsEvent {
			return
		}
		go func() {
			app.SetOpenToolDocuments(from(e.window), "drawing", 0)
			app.SetPendingToolDocuments(from(e.window), false)
			app.ToolDocumentsFlushed(from(e.window))
		}()
	}

	if app.shouldQuit() {
		t.Fatal("wanted shouldQuit to wait for the pending flush")
	}
	waitForQuit(t, quit)

	if len(dialog.asked) != 0 {
		t.Fatalf("wanted zero dialogs once flush saved cleanly, got %+v", dialog.asked)
	}
	flushes := windows.sentNamed(flushToolDocumentsEvent)
	if len(flushes) != 1 || flushes[0].window != first {
		t.Fatalf("wanted one flush event to window %d, got %+v", first, flushes)
	}
}

func TestWindowCloseFlushesOnlyClosingWindowAndSkipsDialogWhenClean(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.SetOpenToolDocuments(from(first), "recipe", 1)
	app.SetPendingToolDocuments(from(first), true)
	app.SetOpenToolDocuments(from(second), "drawing", 1)
	app.SetPendingToolDocuments(from(second), true)
	dialog := withDialog(app, "Cancel")

	windows.onSend = func(e sentEvent) {
		if e.name != flushToolDocumentsEvent {
			return
		}
		go func() {
			app.SetOpenToolDocuments(from(e.window), "recipe", 0)
			app.SetPendingToolDocuments(from(e.window), false)
			app.ToolDocumentsFlushed(from(e.window))
		}()
	}

	windows.close(first)

	if len(dialog.asked) != 0 {
		t.Fatalf("wanted zero dialogs when closing window flushed cleanly, got %+v", dialog.asked)
	}
	flushes := windows.sentNamed(flushToolDocumentsEvent)
	if len(flushes) != 1 || flushes[0].window != first {
		t.Fatalf("wanted flush sent only to closing window %d, got %+v", first, flushes)
	}
	if got := openWindows(windows); len(got) != 1 || got[0] != second {
		t.Fatalf("wanted first window closed and second open, got %v", got)
	}
}

func TestFlushTimeoutOrRemainingFailurePromptsUser(t *testing.T) {
	t.Run("timeout prompts with remaining unsaved drawing", func(t *testing.T) {
		app := newTestApp(t)
		windows := withWindows(app)
		first := windows.open(WindowSpec{})
		app.toolDocsFlushTimeout = 20 * time.Millisecond
		app.SetOpenToolDocuments(from(first), "drawing", 1)
		app.SetPendingToolDocuments(from(first), true)
		dialog := withDialog(app, "Cancel")

		if prevent := app.beforeClose(); !prevent {
			t.Fatal("wanted Cancel after flush timeout to keep Marasi open")
		}
		if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "1 drawing has unsaved changes") {
			t.Fatalf("wanted unsaved drawing dialog after timeout, got %+v", dialog.asked)
		}
	})

	t.Run("timeout with only pending editor buffer still prompts", func(t *testing.T) {
		app := newTestApp(t)
		windows := withWindows(app)
		first := windows.open(WindowSpec{})
		app.toolDocsFlushTimeout = 20 * time.Millisecond
		app.SetPendingToolDocuments(from(first), true)
		dialog := withDialog(app, "Cancel")

		if prevent := app.beforeClose(); !prevent {
			t.Fatal("wanted Cancel after pending-buffer flush timeout to keep Marasi open")
		}
		if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "unsaved changes") {
			t.Fatalf("wanted unsaved changes dialog when pending buffer timed out, got %+v", dialog.asked)
		}
	})

	t.Run("flush completes with remaining failed/conflicted doc prompts", func(t *testing.T) {
		app := newTestApp(t)
		windows := withWindows(app)
		first := windows.open(WindowSpec{})
		app.SetOpenToolDocuments(from(first), "drawing", 2)
		app.SetPendingToolDocuments(from(first), true)
		dialog := withDialog(app, "Cancel")

		windows.onSend = func(e sentEvent) {
			if e.name != flushToolDocumentsEvent {
				return
			}
			go func() {
				// One saved cleanly, one failed (413) or conflicted and stays unsaved.
				app.SetOpenToolDocuments(from(e.window), "drawing", 1)
				app.SetPendingToolDocuments(from(e.window), false)
				app.ToolDocumentsFlushed(from(e.window))
			}()
		}

		if prevent := app.beforeClose(); !prevent {
			t.Fatal("wanted remaining unsaved drawing after flush to prompt")
		}
		if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "1 drawing has unsaved changes") {
			t.Fatalf("wanted remaining 1 drawing named after flush, got %+v", dialog.asked)
		}
	})
}

func TestFlushHandshakeSkippedWhenNoPendingSavesExist(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first := windows.open(WindowSpec{})
	// Failed/conflicted doc exists (unsaved count = 1), but pending = false (not flushable).
	app.SetOpenToolDocuments(from(first), "drawing", 1)
	app.SetPendingToolDocuments(from(first), false)
	dialog := withDialog(app, "Cancel")

	if prevent := app.beforeClose(); !prevent {
		t.Fatal("wanted failed/conflicted drawing to prompt")
	}
	if flushes := windows.sentNamed(flushToolDocumentsEvent); len(flushes) != 0 {
		t.Fatalf("wanted no flush event when pending=false, got %+v", flushes)
	}
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "1 drawing has unsaved changes") {
		t.Fatalf("wanted dialog immediately without flush, got %+v", dialog.asked)
	}
}

func TestRestartToUpdateFlushesPendingToolDocuments(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first := windows.open(WindowSpec{})
	app.updates.status = UpdateStatusRestartPending
	app.SetOpenToolDocuments(from(first), "drawing", 1)
	app.SetPendingToolDocuments(from(first), true)
	dialog := withDialog(app, "Cancel")
	quit := recordQuits(app)

	windows.onSend = func(e sentEvent) {
		if e.name != flushToolDocumentsEvent {
			return
		}
		go func() {
			app.SetOpenToolDocuments(from(e.window), "drawing", 0)
			app.SetPendingToolDocuments(from(e.window), false)
			app.ToolDocumentsFlushed(from(e.window))
		}()
	}

	restarting, err := app.RestartToUpdate()
	if err != nil || !restarting {
		t.Fatalf("wanted RestartToUpdate to proceed after clean flush, got %v, %v", restarting, err)
	}
	if len(dialog.asked) != 0 {
		t.Fatalf("wanted zero dialogs after clean flush on RestartToUpdate, got %+v", dialog.asked)
	}
	if len(quit) != 1 {
		t.Fatalf("wanted quitApp called once, got %d", len(quit))
	}
}

func TestLateToolDocumentsFlushedReplyIsIgnored(t *testing.T) {
	app := newTestApp(t)
	app.ToolDocumentsFlushed(from(1))
	if app.hasWorkToLose() {
		t.Fatal("wanted no work to lose")
	}
}
