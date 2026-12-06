//go:build windows

package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
)

// chromeProfileRunning reports whether a Chrome has profileDir open. Chrome
// on Windows holds a "lockfile" in its user-data directory open, sharing it
// for reading only, and deletes it on close; opening it for writing fails
// while that Chrome runs.
func chromeProfileRunning(profileDir string) bool {
	lock, err := os.OpenFile(filepath.Join(profileDir, "lockfile"), os.O_WRONLY, 0)
	if err == nil {
		lock.Close()
		return false
	}
	return !errors.Is(err, fs.ErrNotExist)
}
