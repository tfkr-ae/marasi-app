package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	goruntime "runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/tfkr-ae/marasi/chrome"
	"github.com/tfkr-ae/marasi/localstore"
)

func TestAppChromeSettings(t *testing.T) {
	t.Run("should start with no paths and no profiles", func(t *testing.T) {
		app := newTestApp(t)
		paths, err := app.GetChromePaths()
		if err != nil || paths == nil || len(paths) != 0 {
			t.Fatalf("wanted: no paths\ngot: %#v, %v", paths, err)
		}
		profiles, err := app.GetChromeProfiles()
		if err != nil || profiles == nil || len(profiles) != 0 {
			t.Fatalf("wanted: no profiles\ngot: %#v, %v", profiles, err)
		}
		assertNoLegacyYAMLArtifacts(t, app.marasiConfigDir)
	})

	t.Run("should read and write Chrome paths and profiles in marasi.db", func(t *testing.T) {
		app := newTestApp(t)
		first := chrome.PathConfig{OS: "darwin", Path: "/Applications/Chrome.app"}
		second := chrome.PathConfig{OS: "linux", Path: "/usr/bin/google-chrome"}
		if _, err := app.AddChromePath(" "+first.Path+" ", first.OS); err != nil {
			t.Fatalf("adding first path: %v", err)
		}
		paths, err := app.AddChromePath(second.Path, second.OS)
		if err != nil || !reflect.DeepEqual(paths, []chrome.PathConfig{first, second}) {
			t.Fatalf("wanted: %v\ngot: %v, %v", []chrome.PathConfig{first, second}, paths, err)
		}
		if _, err := app.AddChromeProfile("work"); err != nil {
			t.Fatalf("adding first profile: %v", err)
		}
		profiles, err := app.AddChromeProfile(" client ")
		if err != nil || !reflect.DeepEqual(profiles, []string{"work", "client"}) {
			t.Fatalf("wanted: [work client]\ngot: %v, %v", profiles, err)
		}

		// Verify persistence in marasi.db via localstore directly.
		cfg := readMachineConfig(t, app.marasiConfigDir)
		if !reflect.DeepEqual(cfg.ChromePaths, []chrome.PathConfig{first, second}) {
			t.Fatalf("wanted marasi.db chrome_paths %v\ngot: %v", []chrome.PathConfig{first, second}, cfg.ChromePaths)
		}
		if !reflect.DeepEqual(cfg.ChromeProfiles, []string{"work", "client"}) {
			t.Fatalf("wanted marasi.db chrome_profiles [work client]\ngot: %v", cfg.ChromeProfiles)
		}

		// Remove one path and verify the other remains.
		paths, err = app.DeleteChromePath(first.Path, first.OS)
		if err != nil || !reflect.DeepEqual(paths, []chrome.PathConfig{second}) {
			t.Fatalf("wanted: [%v]\ngot: %v, %v", second, paths, err)
		}

		assertNoLegacyYAMLArtifacts(t, app.marasiConfigDir)
		if appText := readAppConfig(t, app.Config.ConfigDir); strings.Contains(appText, "chrome_paths") || strings.Contains(appText, "chrome_profiles") {
			t.Fatalf("wanted: no Chrome settings in marasi_appconfig.yaml\ngot:\n%s", appText)
		}
	})

	t.Run("should automatically migrate legacy marasi_config.yaml once into marasi.db and keep other machine settings", func(t *testing.T) {
		app := newTestApp(t)
		writeLegacyMarasiConfig(t, app, "# machine config\nupdates:\n    channel: nightly\nupstream_proxies:\n    - name: corp\n      url: http://proxy:3128\nchrome_dirs:\n    - os: darwin\n      path: /Applications/Chrome.app\nchrome_profiles:\n    - work\n")

		paths, err := app.GetChromePaths()
		if err != nil || !reflect.DeepEqual(paths, []chrome.PathConfig{{OS: "darwin", Path: "/Applications/Chrome.app"}}) {
			t.Fatalf("wanted: imported darwin path\ngot: %v, %v", paths, err)
		}
		profiles, err := app.GetChromeProfiles()
		if err != nil || !reflect.DeepEqual(profiles, []string{"work"}) {
			t.Fatalf("wanted: [work]\ngot: %v, %v", profiles, err)
		}

		// Legacy YAML is backed up and no longer active.
		assertNoLegacyYAMLArtifacts(t, app.marasiConfigDir)
		bakInfo, err := os.Stat(filepath.Join(app.marasiConfigDir, "marasi_config.yaml.bak"))
		if err != nil {
			t.Fatalf("wanted marasi_config.yaml.bak after migration: %v", err)
		}
		if goruntime.GOOS != "windows" && bakInfo.Mode().Perm() != 0600 {
			t.Fatalf("wanted backup permissions 0600\ngot: %o", bakInfo.Mode().Perm())
		}

		// Mutations write to marasi.db while preserving other imported settings.
		second := chrome.PathConfig{OS: "linux", Path: "/usr/bin/google-chrome"}
		paths, err = app.AddChromePath(second.Path, second.OS)
		if err != nil || len(paths) != 2 {
			t.Fatalf("wanted: 2 paths\ngot: %v, %v", paths, err)
		}
		profiles, err = app.AddChromeProfile(" client ")
		if err != nil || !reflect.DeepEqual(profiles, []string{"work", "client"}) {
			t.Fatalf("wanted: [work client]\ngot: %v, %v", profiles, err)
		}

		cfg := readMachineConfig(t, app.marasiConfigDir)
		if cfg.Updates.Channel != "nightly" || len(cfg.UpstreamProxies) != 1 || cfg.UpstreamProxies[0].Name != "corp" || cfg.UpstreamProxies[0].URL != "http://proxy:3128" {
			t.Fatalf("wanted: imported updates and upstream_proxies preserved\ngot: %+v", cfg)
		}
		if !reflect.DeepEqual(cfg.ChromeProfiles, []string{"work", "client"}) {
			t.Fatalf("wanted: [work client]\ngot: %v", cfg.ChromeProfiles)
		}
		assertNoLegacyYAMLArtifacts(t, app.marasiConfigDir)

		// One-time import: a later marasi_config.yaml is ignored.
		writeLegacyMarasiConfig(t, app, "chrome_profiles:\n    - stale\n")
		profiles, err = app.GetChromeProfiles()
		if err != nil || !reflect.DeepEqual(profiles, []string{"work", "client"}) {
			t.Fatalf("wanted: stale YAML not re-imported ([work client])\ngot: %v, %v", profiles, err)
		}
	})

	t.Run("should coordinate Chrome settings safely across concurrent instances sharing marasi.db", func(t *testing.T) {
		app1 := newTestApp(t)
		app2 := newApp(app1.Config.ConfigDir)
		app2.marasiConfigDir = app1.marasiConfigDir

		store, err := localstore.Open(context.Background(), app1.marasiConfigDir)
		if err != nil {
			t.Fatalf("opening peer localstore: %v", err)
		}
		defer store.Close()

		const workers = 6
		errs := make(chan error, workers*3)
		var wg sync.WaitGroup
		for i := range workers {
			wg.Add(3)
			go func(idx int) {
				defer wg.Done()
				_, err := app1.AddChromeProfile(fmt.Sprintf("app1-%d", idx))
				if err != nil {
					errs <- fmt.Errorf("app1 profile %d: %w", idx, err)
				}
			}(i)
			go func(idx int) {
				defer wg.Done()
				_, err := app2.AddChromePath(fmt.Sprintf("/opt/chrome-%d", idx), "linux")
				if err != nil {
					errs <- fmt.Errorf("app2 path %d: %w", idx, err)
				}
			}(i)
			go func(idx int) {
				defer wg.Done()
				_, err := store.AddChromeProfile(context.Background(), fmt.Sprintf("cli-%d", idx))
				if err != nil {
					errs <- fmt.Errorf("store profile %d: %w", idx, err)
				}
			}(i)
		}
		wg.Wait()
		close(errs)
		for err := range errs {
			t.Fatal(err)
		}

		profiles, err := app1.GetChromeProfiles()
		if err != nil {
			t.Fatalf("reading profiles: %v", err)
		}
		paths, err := app1.GetChromePaths()
		if err != nil {
			t.Fatalf("reading paths: %v", err)
		}
		if len(profiles) != workers*2 {
			t.Fatalf("wanted %d profiles\ngot %d: %v", workers*2, len(profiles), profiles)
		}
		if len(paths) != workers {
			t.Fatalf("wanted %d paths\ngot %d: %v", workers, len(paths), paths)
		}
		for i := range workers {
			if !slices.Contains(profiles, fmt.Sprintf("app1-%d", i)) || !slices.Contains(profiles, fmt.Sprintf("cli-%d", i)) {
				t.Fatalf("missing concurrent profile %d in %v", i, profiles)
			}
			wantPath := chrome.PathConfig{OS: "linux", Path: fmt.Sprintf("/opt/chrome-%d", i)}
			if !slices.Contains(paths, wantPath) {
				t.Fatalf("missing concurrent path %v in %v", wantPath, paths)
			}
		}
		assertNoLegacyYAMLArtifacts(t, app1.marasiConfigDir)
	})

	t.Run("should use the CLI's config directory override as Marasi's config directory", func(t *testing.T) {
		override := t.TempDir()
		t.Setenv(cliConfigDirEnv, override)
		app := newApp(t.TempDir())
		if app.marasiConfigDir != override {
			t.Fatalf("wanted: %s\ngot: %s", override, app.marasiConfigDir)
		}
	})

	t.Run("should remove a profile and its Chrome user data", func(t *testing.T) {
		app := newTestApp(t)
		if _, err := app.AddChromeProfile("work"); err != nil {
			t.Fatalf("adding profile: %v", err)
		}
		userData := filepath.Join(app.marasiConfigDir, "chrome_profiles", "work")
		if err := os.MkdirAll(filepath.Join(userData, "Default"), 0700); err != nil {
			t.Fatal(err)
		}
		profiles, err := app.DeleteChromeProfile("work")
		if err != nil || len(profiles) != 0 {
			t.Fatalf("wanted: no profiles\ngot: %v, %v", profiles, err)
		}
		if _, err := os.Stat(userData); !os.IsNotExist(err) {
			t.Fatalf("wanted: %s removed\ngot: %v", userData, err)
		}
	})

	t.Run("should refuse to add, start or remove a name that is not its own directory", func(t *testing.T) {
		app := newTestApp(t)
		launches := recordChromeLaunches(app)
		names := []string{".", " . ", "..", "a/b", "a\x00b"}
		if goruntime.GOOS == "windows" {
			names = append(names, "...", ". .", "work.", "work::$INDEX_ALLOCATION")
		}
		for _, name := range names {
			if _, err := app.AddChromeProfile(name); !errors.Is(err, errChromeInvalid) || !strings.Contains(err.Error(), codeChromeProfileInvalid) {
				t.Errorf("adding %q: wanted: %v (%s)\ngot: %v", name, errChromeInvalid, codeChromeProfileInvalid, err)
			}
			if err := app.StartBrowser(ChromeStart{ConnectionKind: "local", ProxyListener: "127.0.0.1:8080", SPKIHash: "h", Profile: name}); !errors.Is(err, errChromeInvalid) || !strings.Contains(err.Error(), codeChromeProfileInvalid) {
				t.Errorf("starting %q: wanted: %v (%s)\ngot: %v", name, errChromeInvalid, codeChromeProfileInvalid, err)
			}
			if _, err := app.DeleteChromeProfile(name); !errors.Is(err, errChromeInvalid) || !strings.Contains(err.Error(), codeChromeProfileInvalid) {
				t.Errorf("removing unlisted %q: wanted: %v (%s)\ngot: %v", name, errChromeInvalid, codeChromeProfileInvalid, err)
			}
		}
		if len(*launches) != 0 {
			t.Fatalf("wanted: no launch\ngot: %+v", *launches)
		}
	})

	t.Run("should refuse to start a listed invalid name", func(t *testing.T) {
		app := newTestApp(t)
		launches := recordChromeLaunches(app)
		writeLegacyMarasiConfig(t, app, "chrome_profiles:\n    - .\n")
		err := app.StartBrowser(ChromeStart{ConnectionKind: "local", ProxyListener: "127.0.0.1:8080", SPKIHash: "h", Profile: "."})
		if !errors.Is(err, errChromeInvalid) || len(*launches) != 0 {
			t.Fatalf("wanted: %v and no launch\ngot: %v, %+v", errChromeInvalid, err, *launches)
		}
	})

	t.Run("should remove a listed invalid name and delete nothing on disk", func(t *testing.T) {
		app := newTestApp(t)
		names := []string{".", "..", "work/Default", " work ", "...", "work.", "work::$INDEX_ALLOCATION"}
		config := "chrome_profiles:\n    - work\n"
		for _, name := range names {
			config += fmt.Sprintf("    - %q\n", name)
		}
		writeLegacyMarasiConfig(t, app, config)
		data := filepath.Join(app.marasiConfigDir, "chrome_profiles", "work", "Default")
		if err := os.MkdirAll(data, 0700); err != nil {
			t.Fatal(err)
		}
		for i, name := range names {
			profiles, err := app.DeleteChromeProfile(name)
			if want := append([]string{"work"}, names[i+1:]...); err != nil || !reflect.DeepEqual(profiles, want) {
				t.Errorf("removing %q: wanted: %q\ngot: %q, %v", name, want, profiles, err)
			}
			if _, err := os.Stat(data); err != nil {
				t.Fatalf("removing %q deleted another profile's data: %v", name, err)
			}
		}
	})

	t.Run("should keep the directory of a profile whose name differs only in case", func(t *testing.T) {
		app := newTestApp(t)
		if _, err := app.AddChromeProfile("work"); err != nil {
			t.Fatal(err)
		}
		if _, err := app.AddChromeProfile("WORK"); err != nil {
			t.Fatal(err)
		}
		data := filepath.Join(app.marasiConfigDir, "chrome_profiles", "work")
		if err := os.MkdirAll(data, 0700); err != nil {
			t.Fatal(err)
		}
		profiles, err := app.DeleteChromeProfile("WORK")
		if err != nil || !reflect.DeepEqual(profiles, []string{"work"}) {
			t.Fatalf("wanted: [work]\ngot: %v, %v", profiles, err)
		}
		if _, err := os.Stat(data); err != nil {
			t.Fatalf("removing WORK deleted the data of work: %v", err)
		}
	})

	t.Run("should refuse bad or repeated paths and profiles and change nothing", func(t *testing.T) {
		app := newTestApp(t)
		if _, err := app.AddChromePath("/a", "darwin"); err != nil {
			t.Fatal(err)
		}
		if _, err := app.AddChromeProfile("work"); err != nil {
			t.Fatal(err)
		}
		refusals := map[string]func() error{
			"a repeated path":    func() error { _, err := app.AddChromePath("/a", "darwin"); return err },
			"an empty path":      func() error { _, err := app.AddChromePath("", "darwin"); return err },
			"an unknown OS":      func() error { _, err := app.AddChromePath("/c", "plan9"); return err },
			"a missing path":     func() error { _, err := app.DeleteChromePath("/c", "darwin"); return err },
			"a repeated profile": func() error { _, err := app.AddChromeProfile("work"); return err },
			"an empty profile":   func() error { _, err := app.AddChromeProfile("  "); return err },
			"a missing profile":  func() error { _, err := app.DeleteChromeProfile("home"); return err },
		}
		for name, call := range refusals {
			if err := call(); err == nil {
				t.Errorf("%s: wanted: an error\ngot: nil", name)
			}
		}
		paths, err := app.GetChromePaths()
		if err != nil || !reflect.DeepEqual(paths, []chrome.PathConfig{{OS: "darwin", Path: "/a"}}) {
			t.Fatalf("wanted: paths unchanged ([/a])\ngot: %v, %v", paths, err)
		}
		profiles, err := app.GetChromeProfiles()
		if err != nil || !reflect.DeepEqual(profiles, []string{"work"}) {
			t.Fatalf("wanted: profiles unchanged ([work])\ngot: %v, %v", profiles, err)
		}
	})
}

func TestAppChrome(t *testing.T) {
	t.Run("should aim Chrome at the local connection's proxy listener and pin its SPKI hash", func(t *testing.T) {
		app := newTestApp(t)
		launches := recordChromeLaunches(app)
		err := app.StartBrowser(ChromeStart{ConnectionKind: "local", ConnectionURL: "http://127.0.0.1:51391", ProxyListener: "127.0.0.1:51390", SPKIHash: "spki-from-service"})
		if err != nil {
			t.Fatalf("starting Chrome: %v", err)
		}
		want := ChromeLaunch{Address: "127.0.0.1", Port: "51390", SPKIHash: "spki-from-service", ConfigDir: app.marasiConfigDir, Profile: "default-profile", Paths: []chrome.PathConfig{}}
		if len(*launches) != 1 || !reflect.DeepEqual((*launches)[0], want) {
			t.Fatalf("wanted: one launch %+v\ngot: %+v", want, *launches)
		}
	})
	t.Run("should aim Chrome at loopback when the local listener binds every address", func(t *testing.T) {
		app := newTestApp(t)
		launches := recordChromeLaunches(app)
		for _, listener := range []string{"0.0.0.0:8080", "[::]:8080"} {
			if err := app.StartBrowser(ChromeStart{ConnectionKind: "local", ProxyListener: listener, SPKIHash: "h"}); err != nil {
				t.Fatalf("starting Chrome on %s: %v", listener, err)
			}
		}
		for _, launch := range *launches {
			if launch.Address != "127.0.0.1" || launch.Port != "8080" {
				t.Fatalf("wanted: 127.0.0.1:8080\ngot: %s:%s", launch.Address, launch.Port)
			}
		}
	})
	t.Run("should aim Chrome at the remote service's host when its listener binds every address", func(t *testing.T) {
		app := newTestApp(t)
		launches := recordChromeLaunches(app)
		err := app.StartBrowser(ChromeStart{ConnectionKind: "remote", ConnectionURL: "http://lab.example:51391", ProxyListener: "0.0.0.0:8080", SPKIHash: "h"})
		if err != nil {
			t.Fatalf("starting Chrome: %v", err)
		}
		if got := (*launches)[0]; got.Address != "lab.example" || got.Port != "8080" {
			t.Fatalf("wanted: lab.example:8080\ngot: %s:%s", got.Address, got.Port)
		}
	})
	t.Run("should aim Chrome at a remote listener's own address", func(t *testing.T) {
		app := newTestApp(t)
		launches := recordChromeLaunches(app)
		err := app.StartBrowser(ChromeStart{ConnectionKind: "remote", ConnectionURL: "http://lab.example:51391", ProxyListener: "[fd00::5]:8080", SPKIHash: "h"})
		if err != nil {
			t.Fatalf("starting Chrome: %v", err)
		}
		if got := (*launches)[0]; got.Address != "fd00::5" || got.Port != "8080" {
			t.Fatalf("wanted: fd00::5 port 8080\ngot: %s port %s", got.Address, got.Port)
		}
	})
	t.Run("should refuse a remote listener that binds loopback only", func(t *testing.T) {
		app := newTestApp(t)
		launches := recordChromeLaunches(app)
		for _, listener := range []string{"127.0.0.1:8080", "127.0.0.2:8080", "[::1]:8080", "localhost:8080"} {
			err := app.StartBrowser(ChromeStart{ConnectionKind: "remote", ConnectionURL: "http://lab.example:51391", ProxyListener: listener, SPKIHash: "h"})
			if err == nil || !strings.Contains(err.Error(), "listener_loopback:") {
				t.Errorf("%s: wanted: listener_loopback error\ngot: %v", listener, err)
			}
		}
		if len(*launches) != 0 {
			t.Fatalf("wanted: no launch\ngot: %+v", *launches)
		}
	})
	t.Run("should refuse to start Chrome while the proxy listener is stopped", func(t *testing.T) {
		app := newTestApp(t)
		launches := recordChromeLaunches(app)
		err := app.StartBrowser(ChromeStart{ConnectionKind: "local", SPKIHash: "h"})
		if err == nil || !strings.Contains(err.Error(), "listener_inactive:") {
			t.Fatalf("wanted: listener_inactive error\ngot: %v", err)
		}
		if len(*launches) != 0 {
			t.Fatalf("wanted: no launch\ngot: %+v", *launches)
		}
	})
	t.Run("should start a configured profile with the configured paths", func(t *testing.T) {
		app := newTestApp(t)
		launches := recordChromeLaunches(app)
		if _, err := app.AddChromeProfile("work"); err != nil {
			t.Fatalf("adding profile: %v", err)
		}
		path := chrome.PathConfig{OS: "darwin", Path: "/custom/chrome"}
		if _, err := app.AddChromePath(path.Path, path.OS); err != nil {
			t.Fatalf("adding path: %v", err)
		}
		if err := app.StartBrowser(ChromeStart{ConnectionKind: "local", ProxyListener: "127.0.0.1:8080", SPKIHash: "h", Profile: "work"}); err != nil {
			t.Fatalf("starting Chrome: %v", err)
		}
		got := (*launches)[0]
		if got.Profile != "work" || !reflect.DeepEqual(got.Paths, []chrome.PathConfig{path}) {
			t.Fatalf("wanted: profile work with %v\ngot: %+v", path, got)
		}
	})
	t.Run("should refuse a profile that isn't configured", func(t *testing.T) {
		app := newTestApp(t)
		launches := recordChromeLaunches(app)
		err := app.StartBrowser(ChromeStart{ConnectionKind: "local", ProxyListener: "127.0.0.1:8080", SPKIHash: "h", Profile: "missing"})
		if !errors.Is(err, errChromeNotFound) {
			t.Fatalf("wanted: %v\ngot: %v", errChromeNotFound, err)
		}
		if len(*launches) != 0 {
			t.Fatalf("wanted: no launch\ngot: %+v", *launches)
		}
	})
	t.Run("should code a launch the launcher couldn't start, keeping its cause", func(t *testing.T) {
		app := newTestApp(t)
		app.launchChrome = func(ChromeLaunch) error {
			return errors.New("finding Chrome executable: not found")
		}
		err := app.StartBrowser(ChromeStart{ConnectionKind: "local", ProxyListener: "127.0.0.1:8080", SPKIHash: "h"})
		if err == nil || !strings.Contains(err.Error(), "chrome_launch_failed: finding Chrome executable: not found") {
			t.Fatalf("wanted: the launcher's error with the chrome_launch_failed code\ngot: %v", err)
		}
	})
	t.Run("should refuse to start Chrome without the certificate's SPKI hash", func(t *testing.T) {
		app := newTestApp(t)
		recordChromeLaunches(app)
		if err := app.StartBrowser(ChromeStart{ConnectionKind: "local", ProxyListener: "127.0.0.1:8080"}); err == nil {
			t.Fatal("wanted: an error\ngot: nil")
		}
	})

	t.Run("should start Chrome through the launcher without a CDP endpoint", func(t *testing.T) {
		if goruntime.GOOS == "windows" {
			t.Skip("test executable is a shell script")
		}
		app := newTestApp(t)
		executable, argsPath := writeFakeChrome(t)
		if _, err := app.AddChromePath(executable, goruntime.GOOS); err != nil {
			t.Fatalf("adding fake Chrome: %v", err)
		}
		if err := app.StartBrowser(ChromeStart{ConnectionKind: "local", ProxyListener: "127.0.0.1:51390", SPKIHash: "spki-from-service"}); err != nil {
			t.Fatalf("starting Chrome: %v", err)
		}
		args := readFakeChromeArgs(t, argsPath)
		for _, want := range []string{"--proxy-server=http://127.0.0.1:51390\n", "--ignore-certificate-errors-spki-list=spki-from-service\n"} {
			if !strings.Contains(args, want) {
				t.Fatalf("wanted: %q among arguments\ngot:\n%s", want, args)
			}
		}
		if strings.Contains(args, "--remote-debugging-port") {
			t.Fatalf("wanted: no --remote-debugging-port among arguments\ngot:\n%s", args)
		}
	})
}

// recordChromeLaunches replaces app's Chrome launcher with one that records
// each launch instead of starting Chrome.
func recordChromeLaunches(app *App) *[]ChromeLaunch {
	launches := &[]ChromeLaunch{}
	app.launchChrome = func(launch ChromeLaunch) error {
		*launches = append(*launches, launch)
		return nil
	}
	return launches
}

// writeFakeChrome writes a Chrome stand-in that records its arguments, one
// per line, to argsPath.
func writeFakeChrome(t *testing.T) (executable, argsPath string) {
	t.Helper()
	dir := t.TempDir()
	argsPath = filepath.Join(dir, "args")
	executable = filepath.Join(dir, "chrome")
	script := "#!/bin/sh\nprintf '%s\\n' \"$@\" > \"" + argsPath + ".tmp\" && mv \"" + argsPath + ".tmp\" \"" + argsPath + "\"\n"
	if err := os.WriteFile(executable, []byte(script), 0700); err != nil {
		t.Fatalf("writing fake Chrome: %v", err)
	}
	return executable, argsPath
}

// readFakeChromeArgs waits for the fake Chrome to record its arguments.
func readFakeChromeArgs(t *testing.T, argsPath string) string {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		args, err := os.ReadFile(argsPath)
		if err == nil {
			return string(args)
		}
		if !time.Now().Before(deadline) {
			t.Fatalf("reading fake Chrome arguments: %v", err)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// writeLegacyMarasiConfig writes text as a legacy marasi_config.yaml in app's
// Marasi config directory.
func writeLegacyMarasiConfig(t *testing.T, app *App, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(app.marasiConfigDir, "marasi_config.yaml"), []byte(text), 0600); err != nil {
		t.Fatal(err)
	}
}

// readMachineConfig opens marasi.db in configDir and returns its machine config snapshot.
func readMachineConfig(t *testing.T, configDir string) localstore.MachineConfigSnapshot {
	t.Helper()
	store, err := localstore.Open(context.Background(), configDir)
	if err != nil {
		t.Fatalf("opening localstore: %v", err)
	}
	defer store.Close()
	cfg, err := store.ReadMachineConfig(context.Background())
	if err != nil {
		t.Fatalf("reading machine config: %v", err)
	}
	return cfg
}

// assertNoLegacyYAMLArtifacts verifies neither marasi_config.yaml nor marasi_config.lock exists.
func assertNoLegacyYAMLArtifacts(t *testing.T, configDir string) {
	t.Helper()
	for _, name := range []string{"marasi_config.yaml", "marasi_config.lock"} {
		if _, err := os.Stat(filepath.Join(configDir, name)); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("wanted no %s in %s\ngot: %v", name, configDir, err)
		}
	}
}
