package main

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"sync"
)

// Opening connection windows: Open in New Window on a connection's menu
// (OpenConnectionWindow), and New Window (OpenNewWindow, ⌘⌥N / Ctrl+Alt+N,
// and the macOS menu bar's File ▸ New Window) on the calling window's
// connection. A new window's start spec rides in its URL (windowURL), and
// the frontend's connection store starts on it instead of active_connection
// (frontend/src/lib/startSpec.js). Each window reports where it is now
// (ReportWindowState), so New Window follows a window that switched.

// The start spec's query parameters in a window's URL. The frontend reads
// the same names (startSpec.js).
const (
	startConnectionParam = "connection"
	startPageParam       = "page"
)

// errNoWindows refuses opening a window where the app has one window only.
var errNoWindows = errors.New("new windows are only on the desktop app")

// windowsOffered says whether this build opens more windows: the desktop
// app does; iOS, Android and the -tags server build keep one.
const windowsOffered = !serverBuild && !mobileApp

// windowURL is the URL a window on spec loads: the app's root, with the
// start connection and page in the query when spec names them.
func windowURL(spec WindowSpec) string {
	query := url.Values{}
	if spec.ConnectionID != "" {
		query.Set(startConnectionParam, spec.ConnectionID)
	}
	if spec.Page != "" {
		query.Set(startPageParam, spec.Page)
	}
	if len(query) == 0 {
		return "/"
	}
	return "/?" + query.Encode()
}

// windowAt is where a window says it is: its connection and page.
type windowAt struct {
	connectionID string
	page         string
}

// windowsAt keeps each window's last report by window id.
type windowsAt struct {
	mu       sync.Mutex
	byWindow map[uint]windowAt
}

func (w *windowsAt) report(id uint, at windowAt) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.byWindow == nil {
		w.byWindow = map[uint]windowAt{}
	}
	w.byWindow[id] = at
}

func (w *windowsAt) get(id uint) (windowAt, bool) {
	w.mu.Lock()
	defer w.mu.Unlock()
	at, ok := w.byWindow[id]
	return at, ok
}

func (w *windowsAt) drop(id uint) {
	w.mu.Lock()
	defer w.mu.Unlock()
	delete(w.byWindow, id)
}

// OpensWindows says whether the app opens more windows here, for the
// frontend to show or hide New Window and Open in New Window.
func (a *App) OpensWindows() bool {
	return windowsOffered
}

// ReportWindowState records the calling window's connection and page, as
// the window's frontend reports them whenever either changes, and saves the
// open windows for the next launch (window_restore.go).
func (a *App) ReportWindowState(ctx context.Context, connectionID, page string) {
	a.windowsAt.report(callingWindow(ctx), windowAt{connectionID: connectionID, page: page})
	a.windowsChanged()
}

// OpenConnectionWindow opens a new window on connection id.
func (a *App) OpenConnectionWindow(ctx context.Context, id string) error {
	if !windowsOffered {
		return errNoWindows
	}
	if !a.connectionSaved(id) {
		return fmt.Errorf("no connection %s", id)
	}
	a.openWindow(WindowSpec{ConnectionID: id, Bounds: a.cascadeFrom(callingWindow(ctx))})
	return nil
}

// OpenNewWindow opens a new window on the calling window's connection.
func (a *App) OpenNewWindow(ctx context.Context) error {
	if !windowsOffered {
		return errNoWindows
	}
	a.openNewWindowFrom(callingWindow(ctx))
	return nil
}

// openNewWindowFrom opens a new window on window id's connection.
func (a *App) openNewWindowFrom(id uint) {
	a.openWindow(WindowSpec{ConnectionID: a.windowConnection(id), Bounds: a.cascadeFrom(id)})
}

// cascadeOffset is how far down and right a new window opens from the
// window it came from, so it doesn't hide it.
const cascadeOffset = 28

// cascadeFrom is where a window opened from window id goes: id's size,
// offset by cascadeOffset. Without that window it is nil, the default.
func (a *App) cascadeFrom(id uint) *WindowBounds {
	for _, window := range a.windows.list() {
		if window.ID == id && window.Bounds.Width > 0 && window.Bounds.Height > 0 {
			b := window.Bounds
			b.X += cascadeOffset
			b.Y += cascadeOffset
			return &b
		}
	}
	return nil
}

// windowConnection is the connection window id is on: what it reported
// last, else the one it started on, else the active connection.
func (a *App) windowConnection(id uint) string {
	if at, ok := a.windowsAt.get(id); ok && at.connectionID != "" && a.connectionSaved(at.connectionID) {
		return at.connectionID
	}
	for _, window := range a.windows.list() {
		if window.ID == id && window.ConnectionID != "" && a.connectionSaved(window.ConnectionID) {
			return window.ConnectionID
		}
	}
	return a.ListConnections().ActiveID
}

// openInWindow reports whether any open window is on connection id.
func (a *App) openInWindow(id string) bool {
	if a.windows == nil {
		return false
	}
	for _, window := range a.windows.list() {
		if a.windowConnection(window.ID) == id {
			return true
		}
	}
	return false
}

// connectionSaved says whether id is Local or a saved connection.
func (a *App) connectionSaved(id string) bool {
	if id == localConnectionID {
		return true
	}
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	return a.findConnection(id) >= 0
}
