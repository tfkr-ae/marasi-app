package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"

	"github.com/tfkr-ae/marasi/chrome"
	"github.com/tfkr-ae/marasi/localstore"
)

// The Chrome paths and profiles Start Chrome uses are this machine's, in
// Marasi's machine-local SQLite store (marasi.db in Marasi's config
// directory), shared with the Marasi CLI and every service instance,
// whatever the connection: Chrome runs on this machine. Opening the store
// through marasi/localstore also performs the one-time legacy import from
// marasi_config.yaml when present.

var (
	errChromeNotFound      = errors.New("not found")
	errChromeAlreadyExists = errors.New("already exists")
	errChromeInvalid       = errors.New("invalid")
)

// chromeSettings is the Chrome part of Marasi's machine-local config.
type chromeSettings struct {
	paths    []chrome.PathConfig
	profiles []string
}

// validChromePath reports whether path names an executable for an OS the
// launcher knows.
func validChromePath(path chrome.PathConfig) bool {
	if path.Path == "" {
		return false
	}
	switch path.OS {
	case "darwin", "linux", "windows":
		return true
	default:
		return false
	}
}

// validProfileName trims name and refuses one that isn't a directory of its
// own under chrome_profiles, since the profile names its user-data directory.
func validProfileName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if !ownDirName(name) {
		return "", codedError("checking Chrome profile", codeChromeProfileInvalid,
			fmt.Errorf("%q: %w name", name, errChromeInvalid))
	}
	return name, nil
}

// ownDirName reports whether name is a single directory name that opens the
// directory it spells. It is Marasi's filename.ValidDir, which is internal to
// Marasi's module.
func ownDirName(name string) bool {
	// "." is local and its own base, but it names the parent directory.
	if name == "" || name == "." || strings.ContainsRune(name, 0) || !filepath.IsLocal(name) || filepath.Base(name) != name {
		return false
	}
	return runtime.GOOS != "windows" || !windowsAlias(name)
}

// windowsAlias reports whether Windows opens a different entry than the one
// name spells: it drops trailing dots and spaces ("a." is "a", "..." the
// parent), and reads what follows a colon as a stream of the entry before it.
func windowsAlias(name string) bool {
	return strings.TrimRight(name, ". ") != name || strings.Contains(name, ":")
}

// withChromeStore opens Marasi's machine-local store in Marasi's config
// directory, runs fn against it, and closes it before returning so no
// long-lived SQLite handle or WAL read mark stays open in the desktop shell.
func (a *App) withChromeStore(fn func(context.Context, *localstore.Store) error) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	store, err := localstore.Open(ctx, a.marasiConfigDir)
	if err != nil {
		return err
	}
	fnErr := fn(ctx, store)
	closeErr := store.Close()
	if fnErr != nil {
		return fnErr
	}
	return closeErr
}

// chromeSettings reads both Chrome paths and profiles from Marasi's
// machine-local store in a single open.
func (a *App) chromeSettings() (chromeSettings, error) {
	settings := chromeSettings{paths: []chrome.PathConfig{}, profiles: []string{}}
	err := a.withChromeStore(func(ctx context.Context, store *localstore.Store) error {
		paths, err := store.ListChromePaths(ctx)
		if err != nil {
			return err
		}
		profiles, err := store.ListChromeProfiles(ctx)
		if err != nil {
			return err
		}
		settings.paths = paths
		settings.profiles = profiles
		return nil
	})
	return settings, err
}

// GetChromePaths returns the Chrome executables Start Chrome tries first.
func (a *App) GetChromePaths() ([]chrome.PathConfig, error) {
	paths := []chrome.PathConfig{}
	err := a.withChromeStore(func(ctx context.Context, store *localstore.Store) error {
		var err error
		paths, err = store.ListChromePaths(ctx)
		return err
	})
	return paths, err
}

// AddChromePath adds a Chrome executable for os and returns the paths.
func (a *App) AddChromePath(path, os string) ([]chrome.PathConfig, error) {
	entry := chrome.PathConfig{OS: os, Path: strings.TrimSpace(path)}
	if !validChromePath(entry) {
		return []chrome.PathConfig{}, fmt.Errorf("adding chrome path: %w path or OS", errChromeInvalid)
	}
	paths := []chrome.PathConfig{}
	err := a.withChromeStore(func(ctx context.Context, store *localstore.Store) error {
		var err error
		paths, err = store.AddChromePath(ctx, entry)
		if errors.Is(err, localstore.ErrAlreadyExists) {
			return fmt.Errorf("adding chrome path %s: %w", entry.Path, errChromeAlreadyExists)
		}
		if err != nil {
			return fmt.Errorf("adding chrome path %s: %w", entry.Path, err)
		}
		return nil
	})
	return paths, err
}

// DeleteChromePath removes a Chrome executable and returns the paths.
func (a *App) DeleteChromePath(path, os string) ([]chrome.PathConfig, error) {
	entry := chrome.PathConfig{OS: os, Path: path}
	paths := []chrome.PathConfig{}
	err := a.withChromeStore(func(ctx context.Context, store *localstore.Store) error {
		var err error
		paths, err = store.DeleteChromePath(ctx, entry)
		if errors.Is(err, localstore.ErrNotFound) {
			return fmt.Errorf("deleting chrome path %s: %w", path, errChromeNotFound)
		}
		if err != nil {
			return fmt.Errorf("deleting chrome path %s: %w", path, err)
		}
		return nil
	})
	return paths, err
}

// GetChromeProfiles returns the Chrome profiles besides the default one.
func (a *App) GetChromeProfiles() ([]string, error) {
	profiles := []string{}
	err := a.withChromeStore(func(ctx context.Context, store *localstore.Store) error {
		var err error
		profiles, err = store.ListChromeProfiles(ctx)
		return err
	})
	return profiles, err
}

// AddChromeProfile adds a Chrome profile and returns the profiles. Chrome
// creates its user-data directory on first start.
func (a *App) AddChromeProfile(name string) ([]string, error) {
	profile, err := validProfileName(name)
	if err != nil {
		return []string{}, fmt.Errorf("adding: %w", err)
	}
	profiles := []string{}
	err = a.withChromeStore(func(ctx context.Context, store *localstore.Store) error {
		var err error
		profiles, err = store.AddChromeProfile(ctx, profile)
		if errors.Is(err, localstore.ErrAlreadyExists) {
			return fmt.Errorf("adding chrome profile %s: %w", profile, errChromeAlreadyExists)
		}
		if err != nil {
			return fmt.Errorf("adding chrome profile %s: %w", profile, err)
		}
		return nil
	})
	return profiles, err
}

// DeleteChromeProfile removes a Chrome profile and its user-data directory
// under chrome_profiles in Marasi's config directory, and returns the
// profiles. A listed name AddChromeProfile would refuse has no directory of
// its own, so only its entry is removed.
func (a *App) DeleteChromeProfile(name string) ([]string, error) {
	profiles := []string{}
	err := a.withChromeStore(func(ctx context.Context, store *localstore.Store) error {
		current, err := store.ListChromeProfiles(ctx)
		if err != nil {
			return err
		}
		profile := name
		if !slices.Contains(current, profile) {
			if profile, err = validProfileName(name); err != nil {
				return fmt.Errorf("deleting: %w", err)
			}
			if !slices.Contains(current, profile) {
				return fmt.Errorf("deleting chrome profile %s: %w", profile, errChromeNotFound)
			}
		}
		if err := a.removeChromeProfileDir(profile); err != nil {
			return fmt.Errorf("deleting chrome profile %s: %w", profile, err)
		}
		profiles, err = store.DeleteChromeProfile(ctx, profile)
		if errors.Is(err, localstore.ErrNotFound) {
			return fmt.Errorf("deleting chrome profile %s: %w", profile, errChromeNotFound)
		}
		if err != nil {
			return fmt.Errorf("deleting chrome profile %s: %w", profile, err)
		}
		return nil
	})
	return profiles, err
}

// removeChromeProfileDir removes the profile's directory only when an entry
// of chrome_profiles is spelled exactly like the profile: a file system that
// ignores case opens work for the path WORK, so removing by path alone could
// delete another profile's data.
func (a *App) removeChromeProfileDir(profile string) error {
	if !ownDirName(profile) || profile != strings.TrimSpace(profile) {
		return nil
	}
	dir := filepath.Join(a.marasiConfigDir, "chrome_profiles")
	entries, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !slices.ContainsFunc(entries, func(entry os.DirEntry) bool { return entry.Name() == profile }) {
		return nil
	}
	return os.RemoveAll(filepath.Join(dir, profile))
}
