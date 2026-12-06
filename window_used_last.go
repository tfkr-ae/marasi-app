package main

import (
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// usedLast remembers which connection window the researcher used last: the
// one a second launch brings to the front. Windows report it as they gain
// focus (window_seam_wails.go).
type usedLast struct {
	mu sync.Mutex
	id uint
}

// windowUsed records window id as the window used last.
func (a *App) windowUsed(id uint) {
	a.usedLast.mu.Lock()
	defer a.usedLast.mu.Unlock()
	a.usedLast.id = id
}

// windowUsedLast returns the window used last. When none was used yet, or
// it has since closed, it is the window opened last; noWindow when none is
// open.
func (a *App) windowUsedLast() uint {
	a.usedLast.mu.Lock()
	used := a.usedLast.id
	a.usedLast.mu.Unlock()
	open := a.windows.list()
	for _, window := range open {
		if window.ID == used {
			return used
		}
	}
	if len(open) == 0 {
		return noWindow
	}
	return open[len(open)-1].ID
}

// secondLaunch is Marasi being launched again while it runs: Wails' single
// instance lock hands the launch to this copy, which brings the window used
// last to the front and opens nothing.
func (a *App) secondLaunch() {
	if id := a.windowUsedLast(); id != noWindow {
		a.windows.focus(id)
	}
}

// singleInstanceID is the single instance lock's id, the app's bundle
// identifier. Keep it stable: a build with another id runs beside this one.
const singleInstanceID = "com.wails.marasi-app"

// singleInstance turns on Wails' single instance lock for the desktop app:
// a second launch hands off to the running copy (secondLaunch) and exits.
// The mobile apps and the server build run without it.
func (a *App) singleInstance() *application.SingleInstanceOptions {
	if mobileApp || serverBuild {
		return nil
	}
	return &application.SingleInstanceOptions{
		UniqueID: singleInstanceID,
		OnSecondInstanceLaunch: func(application.SecondInstanceData) {
			a.secondLaunch()
		},
	}
}
