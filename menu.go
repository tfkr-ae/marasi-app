package main

import (
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// applicationMenu is the macOS menu bar: the app menu, File with New Window
// alone, and Edit, which carry Quit, New Window and the clipboard
// shortcuts. Wails' default also has File, View, Window and Help, whose
// shortcuts (⌘R reload, ⌘= zoom, ⌘W close) would fire over Marasi's own.
// New Window carries no key: ⌘⌥N is the keybinding profile's
// (global.new-window), which a researcher can move, and a menu key would
// take it first. Other OSes show no menu bar, so it is nil there.
func applicationMenu(newWindow func()) *application.Menu {
	if runtime.GOOS != "darwin" {
		return nil
	}
	menu := application.NewMenu()
	menu.AddRole(application.AppMenu)
	if windowsOffered {
		menu.AddSubmenu("File").Add("New Window").OnClick(func(*application.Context) { newWindow() })
	}
	menu.AddRole(application.EditMenu)
	return menu
}

// newWindowFromMenu opens a new window on the focused window's connection,
// for the menu bar's New Window, which no window calls.
func (a *App) newWindowFromMenu() {
	id := noWindow
	if window := a.wails.Window.Current(); window != nil {
		id = window.ID()
	}
	a.openNewWindowFrom(id)
}
