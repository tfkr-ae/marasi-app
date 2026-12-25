package main

import (
	"slices"
	"testing"
)

// Restoring windows on relaunch (ticket 05): the app config keeps the open
// windows, and a launch reopens them.

// relaunch starts the app again on dir's app config, as a relaunch would,
// and returns the windows it opened.
func relaunch(t *testing.T, dir string) (*App, *fakeWindows) {
	t.Helper()
	app := loadConfigApp(t, dir)
	windows := withWindows(app)
	app.openStartWindows()
	return app, windows
}

func TestALaunchWithNoSavedWindowsOpensOneOnTheActiveConnection(t *testing.T) {
	_, dir := connectionsApp(t, nil)

	_, windows := relaunch(t, dir)

	open := windows.list()
	if len(open) != 1 || open[0].ConnectionID != "" || open[0].Page != "" {
		t.Fatalf("wanted one window on the active connection, got %+v", open)
	}
}

// move moves window id to bounds, as the researcher dragging or resizing it
// would.
func (f *fakeWindows) move(id uint, bounds WindowBounds) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for i := range f.windows {
		if f.windows[i].ID == id {
			f.windows[i].Bounds = bounds
		}
	}
}

// quitAll quits app as ⌘Q with nothing to ask about does: the quit goes
// ahead, then Wails closes every window as it shuts down.
func quitAll(t *testing.T, app *App, windows *fakeWindows) {
	t.Helper()
	if !app.shouldQuit() {
		t.Fatal("wanted the quit to go ahead")
	}
	for _, w := range windows.list() {
		windows.closed(w.ID)
	}
}

func TestQuittingWithTwoWindowsReopensBothWhereTheyWere(t *testing.T) {
	app, dir := connectionsApp(t, nil)
	lab := addLab(t, app)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{ConnectionID: lab.ID})
	app.ReportWindowState(from(first), localConnectionID, "/ledger")
	app.ReportWindowState(from(second), lab.ID, "/logbook")
	windows.move(first, WindowBounds{X: 10, Y: 20, Width: 1200, Height: 800})
	windows.move(second, WindowBounds{X: 900, Y: 40, Width: 1000, Height: 700})

	quitAll(t, app, windows)
	_, reopened := relaunch(t, dir)

	open := reopened.list()
	want := []WindowState{
		{ID: 1, ConnectionID: localConnectionID, Page: "/ledger", Bounds: WindowBounds{X: 10, Y: 20, Width: 1200, Height: 800}},
		{ID: 2, ConnectionID: lab.ID, Page: "/logbook", Bounds: WindowBounds{X: 900, Y: 40, Width: 1000, Height: 700}},
	}
	if !slices.Equal(open, want) {
		t.Fatalf("wanted both windows back where they were,\n got %+v\nwant %+v", open, want)
	}
}

// connections lists the connection each window in windows is on.
func connections(windows []WindowState) []string {
	ids := make([]string, len(windows))
	for i, w := range windows {
		ids[i] = w.ConnectionID
	}
	return ids
}

func TestRestartingForAnUpdateReopensEveryWindow(t *testing.T) {
	app, _ := newInstalledApp(t)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.ReportWindowState(from(first), localConnectionID, "/ledger")
	app.ReportWindowState(from(second), localConnectionID, "/logbook")
	windows.move(second, WindowBounds{X: 300, Y: 60, Width: 1100, Height: 750})
	restarts := recordRestarts(app)

	if restarted, err := app.RestartToUpdate(); err != nil || !restarted {
		t.Fatalf("wanted Marasi restarting, got %v (%v)", restarted, err)
	}
	// The shutdown closes every window before the new build starts.
	for _, w := range windows.list() {
		windows.closed(w.ID)
	}
	if len(restarts.relaunched) != 1 {
		t.Fatalf("wanted one relaunch, got %+v", restarts)
	}
	_, reopened := relaunch(t, app.Config.ConfigDir)

	open := reopened.list()
	want := []WindowState{
		{ID: 1, ConnectionID: localConnectionID, Page: "/ledger"},
		{ID: 2, ConnectionID: localConnectionID, Page: "/logbook", Bounds: WindowBounds{X: 300, Y: 60, Width: 1100, Height: 750}},
	}
	if !slices.Equal(open, want) {
		t.Fatalf("wanted every window back after the restart,\n got %+v\nwant %+v", open, want)
	}
}

func TestASavedWindowWhoseConnectionWasRemovedIsSkipped(t *testing.T) {
	app, dir := connectionsApp(t, nil)
	lab := addLab(t, app)
	windows := withWindows(app)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.ReportWindowState(from(first), lab.ID, "/ledger")
	app.ReportWindowState(from(second), localConnectionID, "/logbook")
	quitAll(t, app, windows)
	// The Lab connection goes while Marasi isn't running its windows, as a
	// hand-edited app config would leave it.
	if err := loadConfigApp(t, dir).RemoveConnection(lab.ID); err != nil {
		t.Fatal(err)
	}

	_, reopened := relaunch(t, dir)

	open := reopened.list()
	if len(open) != 1 || open[0].ConnectionID != localConnectionID || open[0].Page != "/logbook" {
		t.Fatalf("wanted only the Local window reopened, got %+v", open)
	}
}

func TestALaunchWhoseSavedConnectionsAreAllGoneOpensOneOnTheActiveConnection(t *testing.T) {
	app, dir := connectionsApp(t, nil)
	lab := addLab(t, app)
	windows := withWindows(app)
	only := windows.open(WindowSpec{})
	app.ReportWindowState(from(only), lab.ID, "/ledger")
	quitAll(t, app, windows)
	if err := loadConfigApp(t, dir).RemoveConnection(lab.ID); err != nil {
		t.Fatal(err)
	}

	_, reopened := relaunch(t, dir)

	open := reopened.list()
	if len(open) != 1 || open[0].ConnectionID != "" {
		t.Fatalf("wanted one window on the active connection, got %+v", open)
	}
}

// quitClosesWindows makes app's quit close every window once it goes
// ahead, as Wails' shutdown does.
func quitClosesWindows(app *App, windows *fakeWindows) {
	app.quitApp = func() {
		if !app.shouldQuit() {
			return
		}
		for _, w := range windows.list() {
			windows.closed(w.ID)
		}
	}
}

func TestClosingTheLastWindowToQuitKeepsItInTheSavedWindows(t *testing.T) {
	app, dir := connectionsApp(t, nil)
	lab := addLab(t, app)
	windows := withWindows(app)
	quitClosesWindows(app, windows)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.ReportWindowState(from(first), localConnectionID, "/ledger")
	app.ReportWindowState(from(second), lab.ID, "/logbook")
	app.SetUnsavedDraftCount(from(second), 1)
	withDialog(app, "Close Marasi")

	windows.close(first)
	windows.close(second)
	if open := windows.list(); len(open) != 0 {
		t.Fatalf("wanted Marasi quit, got %+v open", open)
	}
	_, reopened := relaunch(t, dir)

	open := reopened.list()
	if len(open) != 1 || open[0].ConnectionID != lab.ID || open[0].Page != "/logbook" {
		t.Fatalf("wanted the window open at the quit reopened, got %+v", open)
	}
}

func TestCancellingTheQuitKeepsSavingTheWindows(t *testing.T) {
	app, dir := connectionsApp(t, nil)
	lab := addLab(t, app)
	windows := withWindows(app)
	quitClosesWindows(app, windows)
	first, second := windows.open(WindowSpec{}), windows.open(WindowSpec{})
	app.SetUnsavedDraftCount(from(first), 1)
	withDialog(app, "Cancel")

	app.askThenQuit()
	app.ReportWindowState(from(first), localConnectionID, "/ledger")
	app.ReportWindowState(from(second), lab.ID, "/logbook")
	windows.close(second)
	// Marasi is killed: only what it saved along the way is left.
	_, reopened := relaunch(t, dir)

	if got := connections(reopened.list()); !slices.Equal(got, []string{localConnectionID}) {
		t.Fatalf("wanted the saved windows to follow on after the cancelled quit, got %v", got)
	}
}

func TestARestoredWindowIsOnScreenOnlyWhenItsTitleBarCanBeReached(t *testing.T) {
	screens := []WindowBounds{
		{X: 0, Y: 0, Width: 1440, Height: 875},
		{X: 1440, Y: -200, Width: 2560, Height: 1415},
	}
	for _, c := range []struct {
		name   string
		window WindowBounds
		want   bool
	}{
		{"on the main screen", WindowBounds{X: 100, Y: 100, Width: 1200, Height: 800}, true},
		{"on the second screen", WindowBounds{X: 2000, Y: 0, Width: 1200, Height: 800}, true},
		{"mostly off the right edge", WindowBounds{X: 3900, Y: 100, Width: 1200, Height: 800}, true},
		{"on an unplugged screen", WindowBounds{X: -1800, Y: 100, Width: 1200, Height: 800}, false},
		{"title bar above every screen", WindowBounds{X: 100, Y: -900, Width: 1200, Height: 800}, false},
		{"only a sliver showing", WindowBounds{X: 4000 - 20, Y: 100, Width: 1200, Height: 800}, false},
	} {
		if got := titleBarOnScreen(c.window, screens); got != c.want {
			t.Errorf("%s: titleBarOnScreen = %v, want %v", c.name, got, c.want)
		}
	}
}

type fakeBoundsWindow struct {
	minimised     bool
	x, y          int
	width, height int
}

func (f fakeBoundsWindow) IsMinimised() bool      { return f.minimised }
func (f fakeBoundsWindow) Position() (int, int)   { return f.x, f.y }
func (f fakeBoundsWindow) Size() (int, int)       { return f.width, f.height }

func TestMinimisedWindowKeepsItsNormalBounds(t *testing.T) {
	normal := WindowBounds{X: 120, Y: 80, Width: 1280, Height: 820}
	minimisedWin := fakeBoundsWindow{minimised: true, x: -32000, y: -32000, width: 160, height: 28}

	if got := readNormalBounds(minimisedWin, normal); got != normal {
		t.Fatalf("wanted minimised window to keep its last normal bounds %+v, got %+v", normal, got)
	}
	if got := readNormalBounds(minimisedWin, WindowBounds{}); got != (WindowBounds{}) {
		t.Fatalf("wanted minimised window without prior bounds to keep zero bounds, got %+v", got)
	}
	restoredWin := fakeBoundsWindow{minimised: false, x: 200, y: 150, width: 1400, height: 900}
	want := WindowBounds{X: 200, Y: 150, Width: 1400, Height: 900}
	if got := readNormalBounds(restoredWin, normal); got != want {
		t.Fatalf("wanted restored window to report its live bounds %+v, got %+v", want, got)
	}
}
