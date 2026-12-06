package main

import (
	"runtime"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// On macOS the menu bar carries the Window menu, so AppKit lists the open
// windows there and offers Merge All Windows for native tabs.
func TestMacMenuBarHasTheWindowMenu(t *testing.T) {
	if runtime.GOOS != "darwin" {
		t.Skip("the menu bar is macOS only")
	}
	// The app menu role names the app, so it needs a Wails application.
	application.New(application.Options{Name: "Marasi"})
	menu := applicationMenu(func() {})
	if menu.FindByRole(application.WindowMenu) == nil {
		t.Fatal("the menu bar has no Window menu")
	}
}
