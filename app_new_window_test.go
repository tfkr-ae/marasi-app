package main

import (
	"net/url"
	"testing"
)

// Opening connection windows (ticket 02): Open in New Window on a
// connection's menu, and New Window on the calling window's connection.

func TestOpenInNewWindowOpensAWindowOnThatConnection(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	first := windows.open(WindowSpec{})
	lab := addLab(t, app)

	if err := app.OpenConnectionWindow(from(first), lab.ID); err != nil {
		t.Fatal(err)
	}
	open := windows.list()
	if len(open) != 2 || open[1].ConnectionID != lab.ID {
		t.Fatalf("wanted a second window on %s, got %+v", lab.ID, open)
	}
}

func TestOpenInNewWindowRefusesAConnectionThatIsntSaved(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	first := windows.open(WindowSpec{})

	if err := app.OpenConnectionWindow(from(first), "remote-gone"); err == nil {
		t.Fatal("wanted an unknown connection refused")
	}
	if open := windows.list(); len(open) != 1 {
		t.Fatalf("wanted no window opened, got %+v", open)
	}
}

func TestNewWindowOpensOnTheCallingWindowsConnection(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	onLocal := windows.open(WindowSpec{})
	onLab := windows.open(WindowSpec{})
	app.ReportWindowState(from(onLocal), "local", "/ledger")
	app.ReportWindowState(from(onLab), lab.ID, "/logbook")

	if err := app.OpenNewWindow(from(onLab)); err != nil {
		t.Fatal(err)
	}
	open := windows.list()
	if len(open) != 3 || open[2].ConnectionID != lab.ID {
		t.Fatalf("wanted a third window on %s, got %+v", lab.ID, open)
	}
}

func TestNewWindowFollowsTheConnectionTheWindowSwitchedTo(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	window := windows.open(WindowSpec{ConnectionID: lab.ID})
	app.ReportWindowState(from(window), "local", "")

	if err := app.OpenNewWindow(from(window)); err != nil {
		t.Fatal(err)
	}
	if open := windows.list(); open[1].ConnectionID != "local" {
		t.Fatalf("wanted the new window on local, got %+v", open)
	}
}

func TestNewWindowBeforeTheWindowReportsUsesItsStartConnection(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	window := windows.open(WindowSpec{ConnectionID: lab.ID})

	if err := app.OpenNewWindow(from(window)); err != nil {
		t.Fatal(err)
	}
	if open := windows.list(); open[1].ConnectionID != lab.ID {
		t.Fatalf("wanted the new window on %s, got %+v", lab.ID, open)
	}
}

func TestNewWindowFromNoKnownWindowUsesTheActiveConnection(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	if err := app.SetActiveConnection(lab.ID); err != nil {
		t.Fatal(err)
	}

	if err := app.OpenNewWindow(from(noWindow)); err != nil {
		t.Fatal(err)
	}
	if open := windows.list(); len(open) != 1 || open[0].ConnectionID != lab.ID {
		t.Fatalf("wanted a window on the active connection, got %+v", open)
	}
}

func TestAClosedWindowsReportedConnectionIsForgotten(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	first := windows.open(WindowSpec{})
	app.ReportWindowState(from(first), lab.ID, "")
	windows.closed(first)

	// Wails never reuses an id, but a stale entry must not outlive its window.
	if err := app.OpenNewWindow(from(first)); err != nil {
		t.Fatal(err)
	}
	if open := windows.list(); open[0].ConnectionID != "local" {
		t.Fatalf("wanted the active connection, got %+v", open)
	}
}

func TestAWindowsURLCarriesItsStartSpec(t *testing.T) {
	if got := windowURL(WindowSpec{}); got != "/" {
		t.Fatalf("wanted / with no spec, got %q", got)
	}
	got := windowURL(WindowSpec{ConnectionID: "remote-1a2b", Page: "/logbook"})
	parsed, err := url.Parse(got)
	if err != nil || parsed.Path != "/" {
		t.Fatalf("wanted the app's root, got %q", got)
	}
	query := parsed.Query()
	if query.Get(startConnectionParam) != "remote-1a2b" || query.Get(startPageParam) != "/logbook" {
		t.Fatalf("wanted the connection and page in the query, got %q", got)
	}
}

func TestTheMenuBarsNewWindowOpensOnTheWindowUsedLast(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	onLab := windows.open(WindowSpec{ConnectionID: lab.ID})
	windows.open(WindowSpec{})
	app.windowFocused(onLab)

	app.newWindowFromMenu()
	if open := windows.list(); len(open) != 3 || open[2].ConnectionID != lab.ID {
		t.Fatalf("wanted a third window on %s, got %+v", lab.ID, open)
	}
}

func TestANewWindowOpensOffsetFromTheWindowItCameFrom(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	first := windows.open(WindowSpec{Bounds: &WindowBounds{X: 100, Y: 80, Width: 1200, Height: 800}})

	if err := app.OpenNewWindow(from(first)); err != nil {
		t.Fatal(err)
	}
	if err := app.OpenConnectionWindow(from(first), lab.ID); err != nil {
		t.Fatal(err)
	}
	want := WindowBounds{X: 100 + cascadeOffset, Y: 80 + cascadeOffset, Width: 1200, Height: 800}
	for _, w := range windows.list()[1:] {
		if w.Bounds != want {
			t.Fatalf("wanted the new window at %+v, got %+v", want, w.Bounds)
		}
	}
}

func TestANewWindowFromNoKnownWindowOpensAtTheDefault(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)

	app.openNewWindowFrom(noWindow)
	if open := windows.list(); len(open) != 1 || open[0].Bounds != (WindowBounds{}) {
		t.Fatalf("wanted one window at the default size, got %+v", open)
	}
}
