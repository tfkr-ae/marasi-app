package main

import (
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestWindowTabsFollowsTheSystemByDefault(t *testing.T) {
	app := newTestApp(t)
	if got := app.Config.WindowTabs; got != windowTabsSystem {
		t.Fatalf("WindowTabs = %q, want %q", got, windowTabsSystem)
	}
	if got := app.windowTabbingMode(); got != application.MacWindowTabbingModeAutomatic {
		t.Fatalf("windowTabbingMode() = %v, want Automatic", got)
	}
}

func TestWindowTabsPicksTheTabbingMode(t *testing.T) {
	for setting, want := range map[string]application.MacWindowTabbingMode{
		windowTabsSystem: application.MacWindowTabbingModeAutomatic,
		windowTabsAlways: application.MacWindowTabbingModePreferred,
		windowTabsNever:  application.MacWindowTabbingModeDisallowed,
		"sideways":       application.MacWindowTabbingModeAutomatic,
	} {
		t.Run(setting, func(t *testing.T) {
			app := newTestApp(t)
			if err := app.Config.SetFlag(windowTabsKey, setting); err != nil {
				t.Fatalf("SetFlag: %v", err)
			}
			if got := app.windowTabbingMode(); got != want {
				t.Fatalf("windowTabbingMode() = %v, want %v", got, want)
			}
		})
	}
}

func TestWindowTabsOutlastsARelaunch(t *testing.T) {
	app := newTestApp(t)
	if err := app.Config.SetFlag(windowTabsKey, windowTabsNever); err != nil {
		t.Fatalf("SetFlag: %v", err)
	}
	config, err := LoadConfig(app.Config.ConfigDir)
	if err != nil {
		t.Fatalf("LoadConfig: %v", err)
	}
	if config.WindowTabs != windowTabsNever {
		t.Fatalf("WindowTabs after relaunch = %q, want %q", config.WindowTabs, windowTabsNever)
	}
}
