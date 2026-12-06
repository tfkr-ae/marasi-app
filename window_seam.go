package main

import (
	"context"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// The windows seam (spec "Multi-connection windows"): App opens, focuses,
// closes and lists connection windows, and sends an event to one of them,
// only through a.windows. Production backs it with Wails' window manager
// (window_seam_wails.go); tests fake it. Each window reports its own unsaved
// work, kept here by window id.

// WindowBounds is a window's position and size on screen.
type WindowBounds struct {
	X      int `json:"x"`
	Y      int `json:"y"`
	Width  int `json:"width"`
	Height int `json:"height"`
}

// WindowSpec is what a window starts on: a connection id and page (both ""
// for the active connection and the first page) and its bounds (nil for the
// default size, centred).
type WindowSpec struct {
	ConnectionID string        `json:"connectionId,omitempty"`
	Page         string        `json:"page,omitempty"`
	Bounds       *WindowBounds `json:"bounds,omitempty"`
}

// WindowState is an open window: its id, what it started on, and its bounds
// now.
type WindowState struct {
	ID           uint         `json:"id"`
	ConnectionID string       `json:"connectionId,omitempty"`
	Page         string       `json:"page,omitempty"`
	Bounds       WindowBounds `json:"bounds"`
}

// windowSeam is the desktop's connection windows. A window it opens calls
// App.windowClosing when the researcher closes it, which may cancel the
// close, and App.windowClosed once it has closed, however it closed.
type windowSeam interface {
	// open opens a window on spec and returns its id.
	open(spec WindowSpec) uint
	// focus brings window id to the front.
	focus(id uint)
	// close closes window id, as the researcher closing it would.
	close(id uint)
	// list returns the open windows, in the order they were opened.
	list() []WindowState
	// send sends the event name to window id only.
	send(id uint, name string, data ...any)
}

// noWindow is the window a binding call without one counts as: the server
// build's browser page, which Wails doesn't know as a window, and a mobile
// app's only window when the call doesn't name it.
const noWindow uint = 0

// callingWindow is the id of the window a binding call came from, read from
// the Wails window the call's context carries.
func callingWindow(ctx context.Context) uint {
	if ctx == nil {
		return noWindow
	}
	if window, ok := ctx.Value(application.WindowKey).(interface{ ID() uint }); ok && window != nil {
		return window.ID()
	}
	return noWindow
}

// windowWork is what one window holds in memory only and would lose: its
// dirty Launchpad drafts, whether the Logbook has unsaved edits, its tool
// pages' non-empty documents by kind ("drawing", "recipe"), and the Armory
// runs it shows as active.
type windowWork struct {
	drafts       int
	logbookEdits bool
	toolDocs     map[string]int
	armoryRuns   int
}

// windowsWork keeps each window's windowWork by window id. A report
// replaces only the reporting window's entry, and a closed window's entry
// goes.
type windowsWork struct {
	mu       sync.Mutex
	byWindow map[uint]*windowWork
}

// report changes window id's entry.
func (w *windowsWork) report(id uint, change func(*windowWork)) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.byWindow == nil {
		w.byWindow = map[uint]*windowWork{}
	}
	work := w.byWindow[id]
	if work == nil {
		work = &windowWork{toolDocs: map[string]int{}}
		w.byWindow[id] = work
	}
	change(work)
}

// drop forgets window id's entry.
func (w *windowsWork) drop(id uint) {
	w.mu.Lock()
	defer w.mu.Unlock()
	delete(w.byWindow, id)
}

// combined adds up every window's work.
func (w *windowsWork) combined() windowWork {
	w.mu.Lock()
	defer w.mu.Unlock()
	total := windowWork{toolDocs: map[string]int{}}
	for _, work := range w.byWindow {
		total.drafts += max(work.drafts, 0)
		total.logbookEdits = total.logbookEdits || work.logbookEdits
		for kind, count := range work.toolDocs {
			total.toolDocs[kind] += count
		}
		total.armoryRuns += max(work.armoryRuns, 0)
	}
	return total
}

// losesAnything reports whether work holds anything to lose.
func (work windowWork) losesAnything() bool {
	return work.drafts > 0 || work.logbookEdits || len(work.toolDocs) > 0 || work.armoryRuns > 0
}

// windowClosed forgets window id's unsaved work, and where it was, once it
// has closed.
func (a *App) windowClosed(id uint) {
	a.work.drop(id)
	a.windowsAt.drop(id)
}
