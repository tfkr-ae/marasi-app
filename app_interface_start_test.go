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
	return loadConfigApp(t, dir).InterfaceStarts(from(1)).Held
}

func reportInterfaces(t *testing.T, app *App, ctx context.Context, starting, running []string) {
	t.Helper()
	if err := app.ReportInterfaces(ctx, starting, running); err != nil {
		t.Fatalf("reporting: %v", err)
	}
}

func TestInterfaceStart(t *testing.T) {
	notes, both := []string{"acme/notes"}, []string{"acme/map", "acme/notes"}
	page, other := from(1), from(2)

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
		got, err := app.SetInterfaceStart("acme/map", true)
		if err != nil {
			t.Fatal(err)
		}
		wantHeld(t, got.Held, notes)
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
			wantHeld(t, app.InterfaceStarts(other).Held, both)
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
		wantHeld(t, app.InterfaceStarts(other).Held, nil)
		wantHeld(t, app.InterfaceStarts(page).Held, notes)
		reportInterfaces(t, app, other, []string{"acme/map"}, nil)
		app.interfacesLeft(2)
		wantHeld(t, app.InterfaceStarts(page).Held, both)
	})

	t.Run("one turned off stays off after a restart", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		for _, on := range []bool{false, true, false} {
			if _, err := app.SetInterfaceStart("acme/notes", on); err != nil {
				t.Fatal(err)
			}
			got := loadConfigApp(t, dir).InterfaceStarts(page).Off
			if slices.Contains(got, "acme/notes") == on {
				t.Fatalf("turned on = %v, but off is %v", on, got)
			}
		}
	})

	t.Run("nothing may start when that can't be saved", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		writeAppConfig(t, dir, "[broken")
		if err := app.ReportInterfaces(page, notes, notes); err == nil {
			t.Fatal("wanted an error")
		}
	})
}
