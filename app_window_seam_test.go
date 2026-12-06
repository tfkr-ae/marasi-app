package main

import (
	"context"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// callerWindow stands in for the Wails window a binding call comes from:
// the bindings read only its ID.
type callerWindow struct{ id uint }

func (w callerWindow) ID() uint { return w.id }

// from returns a binding call's context as Wails gives it to a call from
// window id.
func from(id uint) context.Context {
	return context.WithValue(context.Background(), application.WindowKey, callerWindow{id})
}

func TestOneWindowReportingNoDraftsKeepsTheOthersDrafts(t *testing.T) {
	app := newTestApp(t)
	app.SetUnsavedDraftCount(from(1), 2)
	app.SetUnsavedDraftCount(from(2), 0)
	dialog := withDialog(app, "Cancel")

	if prevent := app.beforeClose(); !prevent {
		t.Fatal("wanted the first window's drafts to keep Marasi open")
	}
	if len(dialog.asked) != 1 || !strings.Contains(dialog.asked[0].Message, "2 launchpads have unsaved drafts") {
		t.Fatalf("wanted the first window's drafts named, got %+v", dialog.asked)
	}
}

// fakeWindows is the windows seam over pretend windows: they open, focus,
// close and receive events only in memory, and tell the app about closing
// as Wails' windows do.
type fakeWindows struct {
	app     *App
	mu      sync.Mutex
	nextID  uint
	windows []WindowState
	focused []uint
	sent    []sentEvent
	// onSend, when set, sees each event sent, as that window's page would.
	onSend func(sentEvent)
}

// sentEvent is an event the app sent to one window.
type sentEvent struct {
	window uint
	name   string
	data   []any
}

// withWindows gives app faked windows.
func withWindows(app *App) *fakeWindows {
	windows := &fakeWindows{app: app}
	app.windows = windows
	return windows
}

func (f *fakeWindows) open(spec WindowSpec) uint {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.nextID++
	state := WindowState{ID: f.nextID, ConnectionID: spec.ConnectionID, Page: spec.Page}
	if spec.Bounds != nil {
		state.Bounds = *spec.Bounds
	}
	f.windows = append(f.windows, state)
	return f.nextID
}

func (f *fakeWindows) focus(id uint) {
	f.mu.Lock()
	f.focused = append(f.focused, id)
	f.mu.Unlock()
	// Wails tells the app a window came to the front.
	f.app.windowFocused(id)
}

// close closes window id as the researcher closing it would: the app's
// closing hook may cancel it, and otherwise the window goes.
func (f *fakeWindows) close(id uint) {
	cancelled := false
	f.app.windowClosing(id, func() { cancelled = true })
	if !cancelled {
		f.closed(id)
	}
}

// closed is window id going away, as Wails reports a window that closed.
func (f *fakeWindows) closed(id uint) {
	f.mu.Lock()
	f.windows = slices.DeleteFunc(f.windows, func(w WindowState) bool { return w.ID == id })
	f.mu.Unlock()
	f.app.windowClosed(id)
}

func (f *fakeWindows) list() []WindowState {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.windows)
}

func (f *fakeWindows) send(id uint, name string, data ...any) {
	event := sentEvent{window: id, name: name, data: data}
	f.mu.Lock()
	f.sent = append(f.sent, event)
	onSend := f.onSend
	f.mu.Unlock()
	if onSend != nil {
		onSend(event)
	}
}

// sentNamed returns the events named name sent so far.
func (f *fakeWindows) sentNamed(name string) []sentEvent {
	f.mu.Lock()
	defer f.mu.Unlock()
	var named []sentEvent
	for _, e := range f.sent {
		if e.name == name {
			named = append(named, e)
		}
	}
	return named
}

func TestAClosedWindowsWorkIsForgotten(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.SetUnsavedDraftCount(from(first), 0)
	app.SetUnsavedDraftCount(from(second), 2)
	app.SetUnsavedLogbookEdits(from(second), true)
	app.SetOpenToolDocuments(from(second), "drawing", 1)
	app.SetActiveArmoryRunCount(from(second), 1)
	dialog := withDialog(app, "Cancel")

	windows.closed(second)

	if prevent := app.beforeClose(); prevent {
		t.Fatal("wanted nothing left to keep Marasi open")
	}
	if len(dialog.asked) != 0 {
		t.Fatalf("wanted no question about the closed window's work, got %+v", dialog.asked)
	}
}
