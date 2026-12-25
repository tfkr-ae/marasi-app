package main

import (
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// applicationMenu is the macOS menu bar: the app menu, File with New Window
// alone, Edit, and Window, which carry Quit, New Window, the clipboard
// shortcuts and Minimize (⌘M, which no Marasi default takes). Window is
// AppKit's windows menu: it lists the open windows and, since windows tab
// (TabbingMode Automatic), Merge All Windows. Wails' default also has View
// and Help, whose shortcuts (⌘R reload, ⌘= zoom) would fire over Marasi's
// own, and a File menu with ⌘W close.
// New Window carries no key: ⌘⌥⇧N is the keybinding profile's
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
	menu.AddRole(application.WindowMenu)
	return menu
}

// newWindowFromMenu opens a new window on the connection of the window used
// last, for the menu bar's New Window, which no window calls.
func (a *App) newWindowFromMenu() {
	a.openNewWindowFrom(a.windowUsedLast())
}
