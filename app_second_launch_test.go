package main

import (
	"slices"
	"testing"
)

func TestASecondLaunchFocusesTheWindowUsedLastAndOpensNothing(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first := windows.open(WindowSpec{ConnectionID: "local"})
	windows.open(WindowSpec{ConnectionID: "remote"})
	app.windowFocused(first)

	app.secondLaunch()

	if !slices.Equal(windows.focused, []uint{first}) {
		t.Fatalf("wanted window %d brought to the front, got %v", first, windows.focused)
	}
	if got := len(windows.list()); got != 2 {
		t.Fatalf("wanted no window opened, got %d windows", got)
	}
}

func TestASecondLaunchBeforeAnyWindowWasUsedFocusesTheNewestWindow(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	windows.open(WindowSpec{})
	newest := windows.open(WindowSpec{})

	app.secondLaunch()

	if !slices.Equal(windows.focused, []uint{newest}) {
		t.Fatalf("wanted the newest window %d brought to the front, got %v", newest, windows.focused)
	}
}

func TestASecondLaunchAfterTheWindowUsedLastClosedFocusesAnOpenOne(t *testing.T) {
	app := newTestApp(t)
	windows := withWindows(app)
	first := windows.open(WindowSpec{})
	second := windows.open(WindowSpec{})
	app.windowFocused(first)
	app.windowFocused(second)
	windows.closed(second)

	app.secondLaunch()

	if !slices.Equal(windows.focused, []uint{first}) {
		t.Fatalf("wanted the open window %d brought to the front, got %v", first, windows.focused)
	}
}
