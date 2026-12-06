package main

import "github.com/wailsapp/wails/v3/pkg/application"

// windowTabsKey is the Window tabs setting in app config: whether macOS opens
// a new connection window as a tab. "system" (the default) follows the
// system's "Prefer tabs when opening documents", "always" opens it as a tab,
// "never" keeps every window separate and drops the tab items from the Window
// menu. A window keeps the mode it opened with.
const windowTabsKey = "window_tabs"

const (
	windowTabsSystem = "system"
	windowTabsAlways = "always"
	windowTabsNever  = "never"
)

// macTabbingMode is the macOS tabbing mode for a Window tabs setting;
// anything unknown follows the system.
func macTabbingMode(setting string) application.MacWindowTabbingMode {
	switch setting {
	case windowTabsAlways:
		return application.MacWindowTabbingModePreferred
	case windowTabsNever:
		return application.MacWindowTabbingModeDisallowed
	}
	return application.MacWindowTabbingModeAutomatic
}

// windowTabbingMode is the tabbing mode a connection window opens with.
func (a *App) windowTabbingMode() application.MacWindowTabbingMode {
	if a.Config == nil {
		return macTabbingMode(windowTabsSystem)
	}
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	return macTabbingMode(a.Config.WindowTabs)
}
