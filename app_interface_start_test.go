package main

import (
	"context"
	"slices"
	"testing"
	"testing/synctest"
	"time"
)

// atNextLaunch is what is held when the app dies now and comes up again.
func atNextLaunch(t *testing.T, dir string) []string {
	t.Helper()
	return loadConfigApp(t, dir).InterfaceStarts(from(1), "one").Held
}

// pageIn is a page in a window.
type pageIn struct {
	window context.Context
	id     string
}

// openPage loads p in its window, and returns what is held for it.
func openPage(app *App, p pageIn) []string {
	return app.InterfaceStarts(p.window, p.id).Held
}

func reportInterfaces(t *testing.T, app *App, p pageIn, starting, running []string) {
	t.Helper()
	if app.interfaces.byPage == nil {
		openPage(app, p)
	}
	if err := app.ReportInterfaces(p.id, starting, running); err != nil {
		t.Fatalf("reporting: %v", err)
	}
}

func TestInterfaceStart(t *testing.T) {
	notes, both := []string{"acme/notes"}, []string{"acme/map", "acme/notes"}
	page, other := pageIn{from(1), "one"}, pageIn{from(2), "two"}

	wantHeld := func(t *testing.T, got, want []string) {
		t.Helper()
		if !slices.Equal(got, want) {
			t.Fatalf("held %v, wanted %v", got, want)
		}
	}

	t.Run("those starting when the app died are held until they are turned on", func(t *testing.T) {
		dir := t.TempDir()
		reportInterfaces(t, loadConfigApp(t, dir), page, both, both)
		wantHeld(t, atNextLaunch(t, dir), both)
		// Dying again changes nothing.
		app := loadConfigApp(t, dir)
		reportInterfaces(t, app, page, nil, nil)
		wantHeld(t, atNextLaunch(t, dir), both)
		got, err := app.ReleaseInterface("acme/map")
		if err != nil {
			t.Fatal(err)
		}
		wantHeld(t, got.Held, notes)
		if len(got.On) > 0 {
			t.Fatalf("letting it go turned on %v", got.On)
		}
		wantHeld(t, atNextLaunch(t, dir), notes)
	})

	t.Run("one that is proven isn't held", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		reportInterfaces(t, app, page, notes, notes)
		reportInterfaces(t, app, page, nil, notes)
		wantHeld(t, atNextLaunch(t, dir), nil)
	})

	t.Run("those of a page that froze later are held, unless it comes back", func(t *testing.T) {
		dir := t.TempDir()
		synctest.Test(t, func(t *testing.T) {
			app := loadConfigApp(t, dir)
			for range 5 {
				reportInterfaces(t, app, page, nil, both)
				time.Sleep(interfaceSilence - time.Second)
			}
			wantHeld(t, atNextLaunch(t, dir), nil)
			time.Sleep(2 * time.Second)
			synctest.Wait()
			wantHeld(t, atNextLaunch(t, dir), both)
			// Nor does another window start them meanwhile.
			wantHeld(t, openPage(app, other), both)
			reportInterfaces(t, app, page, nil, both)
			wantHeld(t, atNextLaunch(t, dir), nil)
			// A hidden page, whose timers may sleep, says it runs none.
			reportInterfaces(t, app, page, nil, nil)
			time.Sleep(time.Hour)
			synctest.Wait()
			wantHeld(t, atNextLaunch(t, dir), nil)
			// A quit closes the page, and may then take a while.
			reportInterfaces(t, app, page, nil, both)
			app.quitting.Store(true)
			time.Sleep(time.Hour)
			synctest.Wait()
			wantHeld(t, atNextLaunch(t, dir), nil)
		})
	})

	t.Run("a quit right after a start holds nothing, but one from a frozen page does", func(t *testing.T) {
		for _, c := range []struct {
			after time.Duration
			held  []string
		}{{time.Second, nil}, {interfaceSilence - time.Second, notes}} {
			dir := t.TempDir()
			synctest.Test(t, func(t *testing.T) {
				app := loadConfigApp(t, dir)
				reportInterfaces(t, app, page, notes, notes)
				time.Sleep(c.after)
				app.quitting.Store(true)
				app.interfacesLeft(1)
				app.interfacesQuit()
				wantHeld(t, atNextLaunch(t, dir), c.held)
			})
		}
	})

	t.Run("a page that loads again, or closes, leaves the unproven held", func(t *testing.T) {
		app := loadConfigApp(t, t.TempDir())
		reportInterfaces(t, app, page, notes, notes)
		wantHeld(t, openPage(app, other), nil)
		wantHeld(t, openPage(app, page), notes)
		openPage(app, other)
		reportInterfaces(t, app, other, []string{"acme/map"}, nil)
		app.interfacesLeft(2)
		wantHeld(t, openPage(app, page), both)
	})

	t.Run("a late report of a page counts for that page only", func(t *testing.T) {
		app := loadConfigApp(t, t.TempDir())
		next := pageIn{page.window, "next"}
		reportInterfaces(t, app, page, nil, notes)
		wantHeld(t, openPage(app, next), nil)
		reportInterfaces(t, app, next, notes, notes)
		reportInterfaces(t, app, page, nil, nil)
		if err := app.ReportInterfaces(page.id, notes, notes); err == nil {
			t.Fatal("wanted a start from a page that is gone to be refused")
		}
		wantHeld(t, openPage(app, pageIn{page.window, "third"}), notes)
	})

	t.Run("one turned on or off stays so after a restart", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		for _, on := range []bool{false, true, false} {
			if _, err := app.SetInterfaceStart("acme/notes", on); err != nil {
				t.Fatal(err)
			}
			got := loadConfigApp(t, dir).InterfaceStarts(from(1), "one")
			if slices.Contains(got.Off, "acme/notes") == on || slices.Contains(got.On, "acme/notes") != on {
				t.Fatalf("turned on = %v, but got %+v", on, got)
			}
		}
	})

	t.Run("nothing may start when that can't be saved", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		writeAppConfig(t, dir, "[broken")
		openPage(app, page)
		if err := app.ReportInterfaces(page.id, notes, notes); err == nil {
			t.Fatal("wanted an error")
		}
	})
}
