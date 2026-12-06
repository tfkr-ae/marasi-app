package main

import "github.com/wailsapp/wails/v3/pkg/application"

// singleInstanceID is the single instance lock's id, the app's bundle
// identifier. Keep it stable: a build with another id runs beside this one.
const singleInstanceID = "com.wails.marasi-app"

// singleInstance turns on Wails' single instance lock for the desktop app:
// a second launch hands off to the running copy (secondLaunch) and exits.
// The mobile apps and the server build run without it. An update relaunch
// waits for the old copy to let go of the lock (relaunch_wait.go).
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

// secondLaunch is Marasi being launched again while it runs: it brings the
// window used last to the front and opens nothing.
func (a *App) secondLaunch() {
	if id := a.windowUsedLast(); id != noWindow {
		a.windows.focus(id)
	}
}
