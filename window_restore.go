package main

import (
	"fmt"
	"log"
	"slices"

	"go.yaml.in/yaml/v3"
)

// Restoring windows on relaunch (spec "Multi-connection windows"): app
// config keeps the open connection windows, each with its connection, page,
// position and size, and a launch reopens them. The list is saved whenever
// a window opens or closes or reports a new connection or page, and once
// more as the app quits or restarts for an update, which catches moves and
// resizes. From then on the windows the quit itself closes are not dropped,
// so the list is the windows open at the quit. Drafts, selection, open
// records and the drawer are not kept.

const openWindowsKey = "open_windows"

// SavedWindow is one window in open_windows. Connection is the connection
// id ("" for active_connection), page the in-app path ("" for Home). Width
// and Height 0 mean the default size, centred.
type SavedWindow struct {
	Connection string `yaml:"connection,omitempty"`
	Page       string `yaml:"page,omitempty"`
	X          int    `yaml:"x"`
	Y          int    `yaml:"y"`
	Width      int    `yaml:"width"`
	Height     int    `yaml:"height"`
}

func parseOpenWindows(node *yaml.Node) []SavedWindow {
	if node == nil {
		return nil
	}
	var saved []SavedWindow
	if err := node.Decode(&saved); err != nil {
		log.Printf("[!] %s in the app config isn't valid, ignoring it: %v", openWindowsKey, err)
		return nil
	}
	return saved
}

// spec is the start spec that reopens w.
func (w SavedWindow) spec() WindowSpec {
	spec := WindowSpec{ConnectionID: w.Connection, Page: w.Page}
	if w.Width > 0 && w.Height > 0 {
		spec.Bounds = &WindowBounds{X: w.X, Y: w.Y, Width: w.Width, Height: w.Height}
	}
	return spec
}

// openStartWindows opens the windows a launch starts with: one per saved
// window whose connection is still saved, else one on active_connection.
// iOS, Android and the server build open their one window.
func (a *App) openStartWindows() {
	opened := 0
	if windowsOffered {
		a.Config.mu.Lock()
		saved := slices.Clone(a.Config.openWindows)
		a.Config.mu.Unlock()
		for _, w := range saved {
			if w.Connection != "" && !a.connectionSaved(w.Connection) {
				continue
			}
			a.windows.open(w.spec())
			opened++
		}
	}
	if opened == 0 {
		a.windows.open(WindowSpec{})
	}
}

// openWindow opens a window on spec and saves the open windows.
func (a *App) openWindow(spec WindowSpec) uint {
	id := a.windows.open(spec)
	a.windowsChanged()
	return id
}

// windowsChanged saves the open windows after one opened, closed or
// reported where it is. Once the app is quitting or restarting the list
// stays as saved then, so the windows the quit closes stay in it.
func (a *App) windowsChanged() {
	if a.quitting.Load() || a.restarting.Load() {
		return
	}
	a.saveOpenWindows()
}

// saveOpenWindows writes the open windows to open_windows: each one's
// connection and page as it last reported them (else what it started on),
// and its bounds now.
func (a *App) saveOpenWindows() {
	if !windowsOffered || a.windows == nil {
		return
	}
	open := a.windows.list()
	saved := make([]SavedWindow, 0, len(open))
	for _, w := range open {
		entry := SavedWindow{Connection: w.ConnectionID, Page: w.Page}
		if at, ok := a.windowsAt.get(w.ID); ok {
			entry.Connection, entry.Page = at.connectionID, at.page
		}
		if w.Bounds.Width > 0 && w.Bounds.Height > 0 {
			entry.X, entry.Y = w.Bounds.X, w.Bounds.Y
			entry.Width, entry.Height = w.Bounds.Width, w.Bounds.Height
		}
		saved = append(saved, entry)
	}
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	if slices.Equal(a.Config.openWindows, saved) {
		return
	}
	if err := writeConfigKeys(a.Config.path(), map[string]any{openWindowsKey: saved}); err != nil {
		// The windows still open; only a relaunch misses them.
		log.Printf("[!] %v", fmt.Errorf("saving the open windows: %w", err))
		return
	}
	a.Config.openWindows = saved
}

// A restored window counts as on a screen when at least
// titleBarMinVisible px of its title bar (its top titleBarHeight px) lie in
// one screen's work area, so the researcher can still drag it.
const (
	titleBarHeight     = 28
	titleBarMinVisible = 80
)

// titleBarOnScreen reports whether enough of window's title bar is in one
// of screens' work areas. A window saved on a screen that has since been
// unplugged isn't.
func titleBarOnScreen(window WindowBounds, screens []WindowBounds) bool {
	for _, s := range screens {
		left, right := max(window.X, s.X), min(window.X+window.Width, s.X+s.Width)
		top, bottom := max(window.Y, s.Y), min(window.Y+titleBarHeight, s.Y+s.Height)
		if right-left >= titleBarMinVisible && bottom > top {
			return true
		}
	}
	return false
}
