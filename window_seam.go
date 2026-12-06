package main

import (
	"context"
	"slices"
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
// has closed, and saves the windows still open (unless the app is quitting,
// window_restore.go).
func (a *App) windowClosed(id uint) {
	a.work.drop(id)
	a.windowsAt.drop(id)
	a.endClosing(id)
	a.windowsChanged()
}

// window returns window id's work.
func (w *windowsWork) window(id uint) windowWork {
	w.mu.Lock()
	defer w.mu.Unlock()
	own := windowWork{toolDocs: map[string]int{}}
	if work := w.byWindow[id]; work != nil {
		own.drafts = max(work.drafts, 0)
		own.logbookEdits = work.logbookEdits
		for kind, count := range work.toolDocs {
			own.toolDocs[kind] = count
		}
		own.armoryRuns = max(work.armoryRuns, 0)
	}
	return own
}

// withArmoryRuns returns the windows that show active Armory runs.
func (w *windowsWork) withArmoryRuns() []uint {
	w.mu.Lock()
	defer w.mu.Unlock()
	var ids []uint
	for id, work := range w.byWindow {
		if work.armoryRuns > 0 {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	return ids
}

// windowsUse is how the researcher uses the windows: the window used last,
// and the windows whose close is under way (asking, or about to go).
type windowsUse struct {
	mu       sync.Mutex
	lastUsed uint
	closing  map[uint]bool
}

// windowFocused records window id as the window used last. Windows call it
// when they come to the front.
func (a *App) windowFocused(id uint) {
	a.use.mu.Lock()
	defer a.use.mu.Unlock()
	a.use.lastUsed = id
}

// windowUsedLast is the open window the researcher used last: the one that
// came to the front last, else the one opened last, else noWindow.
func (a *App) windowUsedLast() uint {
	a.use.mu.Lock()
	lastUsed := a.use.lastUsed
	a.use.mu.Unlock()
	if a.windows == nil {
		return lastUsed
	}
	open := a.windows.list()
	if slices.ContainsFunc(open, func(w WindowState) bool { return w.ID == lastUsed }) {
		return lastUsed
	}
	if len(open) == 0 {
		return noWindow
	}
	return open[len(open)-1].ID
}

// sendTo sends the event name to window id only. Without a windows seam,
// or without a window to name, it goes to every window.
func (a *App) sendTo(id uint, name string, data ...any) {
	if a.windows == nil || id == noWindow {
		a.emitEvent(name, data...)
		return
	}
	a.windows.send(id, name, data...)
}

// beginClosing marks window id as closing and reports whether another
// window stays open, one that isn't closing too. It reports ok false when
// id is already closing.
func (a *App) beginClosing(id uint) (others, ok bool) {
	a.use.mu.Lock()
	defer a.use.mu.Unlock()
	if a.use.closing[id] {
		return false, false
	}
	if a.use.closing == nil {
		a.use.closing = map[uint]bool{}
	}
	a.use.closing[id] = true
	if a.windows == nil {
		return false, true
	}
	for _, w := range a.windows.list() {
		if w.ID != id && !a.use.closing[w.ID] {
			return true, true
		}
	}
	return false, true
}

// endClosing unmarks window id as closing.
func (a *App) endClosing(id uint) {
	a.use.mu.Lock()
	defer a.use.mu.Unlock()
	delete(a.use.closing, id)
}
