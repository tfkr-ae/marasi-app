package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

// newWindowsInstallApp returns an App running release 16.10.2026 as
// marasi-app.exe from a temp install directory, installing with the Windows
// installer, that has found a signed 17.10.2026 publishing marasi-app.exe.
func newWindowsInstallApp(t *testing.T) *App {
	t.Helper()
	releases := newFakeReleaseServer(t)
	keys := newSigningKeys(t)
	publishSignedAsset(releases, keys, "17.10.2026", "marasi-app.exe", updateBinary)

	app, _ := newUpdateApp(t, "release", "16.10.2026", releases)
	app.installLocation = filepath.Join(t.TempDir(), "marasi-app.exe")
	if err := os.WriteFile(app.installLocation, runningBinary, 0o755); err != nil {
		t.Fatalf("writing the running build: %v", err)
	}
	app.installer = exeInstaller{}
	app.signingKey = &keys.public
	if check := app.CheckForUpdate(); check.Outcome != UpdateOutcomeAvailable {
		t.Fatalf("wanted an update to install, got %q (%s)", check.Outcome, check.Reason)
	}
	return app
}

func assertFileHolds(t *testing.T, path string, want []byte) {
	t.Helper()
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("reading %s: %v", filepath.Base(path), err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("wanted %s to hold %q, got %q", filepath.Base(path), want, got)
	}
}

func TestInstallingAgainReplacesALeftoverThatWasNotYetRemoved(t *testing.T) {
	app := newWindowsInstallApp(t)
	if err := os.WriteFile(app.installLocation+".old", []byte("15.10.2026"), 0o755); err != nil {
		t.Fatalf("writing a leftover: %v", err)
	}

	result, err := app.InstallUpdate()

	if err != nil || result.Outcome != InstallOutcomeInstalled {
		t.Fatalf("wanted the update installed, got %+v (%v)", result, err)
	}
	assertFileHolds(t, app.installLocation, updateBinary)
	assertFileHolds(t, app.installLocation+".old", runningBinary)
}

func TestTheNextLaunchRemovesThePreviousVersionLeftover(t *testing.T) {
	app := newWindowsInstallApp(t)
	if result, err := app.InstallUpdate(); err != nil || result.Outcome != InstallOutcomeInstalled {
		t.Fatalf("wanted the update installed, got %+v (%v)", result, err)
	}
	next, _ := newUpdateApp(t, "release", "17.10.2026", newFakeReleaseServer(t))
	next.installer = exeInstaller{}
	next.installLocation = app.installLocation

	next.removeUpdateLeftovers()

	assertFileHolds(t, next.installLocation, updateBinary)
	assertOnlyFile(t, next.installLocation)
}
