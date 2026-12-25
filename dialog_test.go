package main

import (
	"slices"
	"testing"
)

// withNativeDialog shows dialogs as goos would, through a fake that answers
// answer, as Wails does on platforms without custom buttons.
func withNativeDialog(app *App, goos, answer string) *fakeDialog {
	dialog := &fakeDialog{answer: answer}
	app.messageDialog = nativeMessageDialog(goos, dialog.show)
	return dialog
}

func TestConfirmingOnWindowsAndLinuxAsksYesOrNo(t *testing.T) {
	for _, goos := range []string{"windows", "linux"} {
		t.Run(goos, func(t *testing.T) {
			app := &App{}
			dialog := withNativeDialog(app, goos, "Yes")

			if !app.confirm("Reinstall latest release", "Continue?") {
				t.Fatalf("wanted Yes to confirm")
			}
			question := dialog.asked[0]
			if question.Type != questionDialog || len(question.Buttons) != 0 || question.DefaultButton != "No" {
				t.Fatalf("wanted a Yes/No question defaulting to No, got %+v", question)
			}
			if question.Title != "Reinstall latest release" || question.Message != "Continue?" {
				t.Fatalf("wanted the title and message kept, got %+v", question)
			}
		})
	}
}

func TestAnsweringNoOnWindowsCancels(t *testing.T) {
	app := &App{}
	withNativeDialog(app, "windows", "No")

	if app.confirm("Close Marasi", "Continue?") {
		t.Fatalf("wanted No to cancel")
	}
}

func TestConfirmingOnMacOSKeepsTheCustomButtons(t *testing.T) {
	app := &App{}
	dialog := withNativeDialog(app, "darwin", "Close Marasi")

	if !app.confirm("Close Marasi", "Continue?") {
		t.Fatalf("wanted the action button to confirm")
	}
	if warning := dialog.asked[0]; warning.Type != warningDialog || len(warning.Buttons) != 2 {
		t.Fatalf("wanted the Cancel and Close Marasi warning, got %+v", warning)
	}
}

func TestDialogsWithoutButtonsGetTheOnesTheOSDraws(t *testing.T) {
	if got := dialogButtons(messageDialogOptions{Type: questionDialog, DefaultButton: "No", CancelButton: "No"}); !slices.Equal(got, []string{"Yes", "No"}) {
		t.Fatalf("wanted Yes and No for a question, got %v", got)
	}
	confirm := messageDialogOptions{Type: warningDialog, Buttons: []string{"Cancel", "Close Marasi"}, DefaultButton: "Cancel", CancelButton: "Cancel"}
	if got := dialogButtons(confirm); !slices.Equal(got, confirm.Buttons) {
		t.Fatalf("wanted the given buttons, got %v", got)
	}
	if got := dismissedButton(confirm); got != "Cancel" {
		t.Fatalf("wanted an unseen dialog to answer Cancel, got %q", got)
	}
}
