//go:build unix

package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"testing"
)

// A Chrome profile running for one connection is refused to another, since
// Chrome would reuse the running browser and its proxy (spec "Chrome
// profiles"). Chrome on unix marks a running profile with a SingletonLock
// symlink, "<host>-<pid>", in its user-data directory; the fake launcher
// writes one for this test process, and removing it is Chrome exiting.
func TestAppChromeProfileGuard(t *testing.T) {
	local := ChromeStart{ConnectionID: "local", ConnectionName: "Local", ConnectionKind: "local", ProxyListener: "127.0.0.1:8080", SPKIHash: "h"}
	lab := ChromeStart{ConnectionID: "lab-1", ConnectionName: "Lab", ConnectionKind: "remote", ConnectionURL: "http://lab.example:51391", ProxyListener: "0.0.0.0:8080", SPKIHash: "h"}

	t.Run("should refuse a profile running for another connection, naming it", func(t *testing.T) {
		app := newTestApp(t)
		launches := runFakeChrome(t, app)
		if err := app.StartBrowser(local); err != nil {
			t.Fatalf("starting Chrome for Local: %v", err)
		}
		err := app.StartBrowser(lab)
		if err == nil || codeCauseOf(err, codeChromeProfileInUse) != "Default is open for Local" {
			t.Fatalf("wanted: %s: Default is open for Local\ngot: %v", codeChromeProfileInUse, err)
		}
		if len(*launches) != 1 {
			t.Fatalf("wanted: one launch\ngot: %+v", *launches)
		}
	})

	t.Run("should name a named profile and the connection it runs for", func(t *testing.T) {
		app := newTestApp(t)
		runFakeChrome(t, app)
		if _, err := app.AddChromeProfile("work"); err != nil {
			t.Fatal(err)
		}
		labWork, localWork := lab, local
		labWork.Profile, localWork.Profile = "work", "work"
		if err := app.StartBrowser(labWork); err != nil {
			t.Fatalf("starting Chrome for Lab: %v", err)
		}
		if err := app.StartBrowser(localWork); codeCauseOf(err, codeChromeProfileInUse) != "work is open for Lab" {
			t.Fatalf("wanted: work is open for Lab\ngot: %v", err)
		}
		if err := app.StartBrowser(local); err != nil {
			t.Fatalf("wanted: Default, which isn't running, to start for Local\ngot: %v", err)
		}
	})

	t.Run("should start a profile again for the connection it runs for", func(t *testing.T) {
		app := newTestApp(t)
		launches := runFakeChrome(t, app)
		for range 2 {
			if err := app.StartBrowser(lab); err != nil {
				t.Fatalf("starting Chrome for Lab: %v", err)
			}
		}
		if len(*launches) != 2 {
			t.Fatalf("wanted: two launches\ngot: %+v", *launches)
		}
	})

	t.Run("should start a profile for any connection once its Chrome exits", func(t *testing.T) {
		app := newTestApp(t)
		launches := runFakeChrome(t, app)
		if err := app.StartBrowser(local); err != nil {
			t.Fatalf("starting Chrome for Local: %v", err)
		}
		exitFakeChrome(t, app, "default-profile")
		if err := app.StartBrowser(lab); err != nil {
			t.Fatalf("starting Chrome for Lab after it exited: %v", err)
		}
		if err := app.StartBrowser(local); codeCauseOf(err, codeChromeProfileInUse) != "Default is open for Lab" {
			t.Fatalf("wanted: Default is open for Lab\ngot: %v", err)
		}
		if len(*launches) != 2 {
			t.Fatalf("wanted: two launches\ngot: %+v", *launches)
		}
	})

	t.Run("should start a profile whose Chrome crashed and left its lock behind", func(t *testing.T) {
		app := newTestApp(t)
		runFakeChrome(t, app)
		if err := app.StartBrowser(local); err != nil {
			t.Fatalf("starting Chrome for Local: %v", err)
		}
		gone := exec.Command("true")
		if err := gone.Run(); err != nil {
			t.Fatal(err)
		}
		lock := filepath.Join(app.marasiConfigDir, "chrome_profiles", "default-profile", "SingletonLock")
		os.Remove(lock)
		if err := os.Symlink(fmt.Sprintf("test-host-%d", gone.Process.Pid), lock); err != nil {
			t.Fatal(err)
		}
		if err := app.StartBrowser(lab); err != nil {
			t.Fatalf("starting Chrome for Lab: %v", err)
		}
	})

	t.Run("should not hold a profile for a connection whose launch failed", func(t *testing.T) {
		app := newTestApp(t)
		runFakeChrome(t, app)
		if err := app.StartBrowser(local); err != nil {
			t.Fatalf("starting Chrome for Local: %v", err)
		}
		exitFakeChrome(t, app, "default-profile")
		started := app.launchChrome
		app.launchChrome = func(ChromeLaunch) error { return errors.New("finding Chrome executable: not found") }
		if err := app.StartBrowser(lab); err == nil {
			t.Fatal("wanted: the launch to fail\ngot: nil")
		}
		app.launchChrome = started
		if err := app.StartBrowser(local); err != nil {
			t.Fatalf("starting Chrome for Local: %v", err)
		}
		if err := app.StartBrowser(lab); codeCauseOf(err, codeChromeProfileInUse) != "Default is open for Local" {
			t.Fatalf("wanted: Default is open for Local\ngot: %v", err)
		}
	})
}

// exitFakeChrome is the profile's Chrome exiting: its SingletonLock goes.
func exitFakeChrome(t *testing.T, app *App, profile string) {
	t.Helper()
	if err := os.Remove(filepath.Join(app.marasiConfigDir, "chrome_profiles", profile, "SingletonLock")); err != nil {
		t.Fatal(err)
	}
}

// runFakeChrome replaces app's Chrome launcher with one that records each
// launch and marks its profile running, as Chrome's SingletonLock does.
func runFakeChrome(t *testing.T, app *App) *[]ChromeLaunch {
	t.Helper()
	launches := &[]ChromeLaunch{}
	app.launchChrome = func(launch ChromeLaunch) error {
		*launches = append(*launches, launch)
		dir := filepath.Join(launch.ConfigDir, "chrome_profiles", launch.Profile)
		if err := os.MkdirAll(dir, 0700); err != nil {
			return err
		}
		lock := filepath.Join(dir, "SingletonLock")
		os.Remove(lock)
		return os.Symlink(fmt.Sprintf("test-host-%d", os.Getpid()), lock)
	}
	return launches
}

// codeCauseOf is the cause a coded error gives after code, as the
// frontend's codeCause reads it, or "" when err doesn't carry code.
func codeCauseOf(err error, code string) string {
	if err == nil {
		return ""
	}
	match := regexp.MustCompile(`\b` + regexp.QuoteMeta(code) + ` \([^)]*\): (.*)$`).FindStringSubmatch(err.Error())
	if match == nil {
		return ""
	}
	return match[1]
}
