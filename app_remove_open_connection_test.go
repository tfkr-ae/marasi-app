package main

import "testing"

// Removing a connection open in a window (ticket 07): refused while any
// window is on it, not only the active connection.

func TestRemovingAConnectionOpenInAnotherWindowIsRefused(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	windows.open(WindowSpec{})
	onLab := windows.open(WindowSpec{})
	app.ReportWindowState(from(onLab), lab.ID, "/ledger")

	if err := app.RemoveConnection(lab.ID); err != errRemoveOpenInWindow {
		t.Fatalf("wanted %v, got %v", errRemoveOpenInWindow, err)
	}
	if len(app.ListConnections().Connections) != 2 {
		t.Fatal("the connection was removed")
	}
}

func TestRemovingAConnectionAWindowStartedOnIsRefused(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	windows.open(WindowSpec{})
	windows.open(WindowSpec{ConnectionID: lab.ID})

	if err := app.RemoveConnection(lab.ID); err != errRemoveOpenInWindow {
		t.Fatalf("wanted %v, got %v", errRemoveOpenInWindow, err)
	}
}

func TestRemovingAConnectionAWindowSwitchedAwayFromWorks(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	window := windows.open(WindowSpec{ConnectionID: lab.ID})
	app.ReportWindowState(from(window), "local", "")

	if err := app.RemoveConnection(lab.ID); err != nil {
		t.Fatal(err)
	}
}

func TestRemovingAConnectionOpenInNoWindowWorks(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	windows.open(WindowSpec{})

	if err := app.RemoveConnection(lab.ID); err != nil {
		t.Fatal(err)
	}
}

func TestRemovingAConnectionAClosedWindowWasOnWorks(t *testing.T) {
	app, _ := connectionsApp(t, nil)
	windows := withWindows(app)
	lab := addLab(t, app)
	windows.open(WindowSpec{})
	onLab := windows.open(WindowSpec{ConnectionID: lab.ID})
	app.ReportWindowState(from(onLab), lab.ID, "")
	windows.close(onLab)

	if err := app.RemoveConnection(lab.ID); err != nil {
		t.Fatal(err)
	}
}
