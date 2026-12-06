//go:build unix

package main

import (
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
)

// chromeProfileRunning reports whether a Chrome has profileDir open. Chrome
// on unix keeps a SingletonLock symlink, "<host>-<pid>", in its user-data
// directory while it runs; a lock whose process is gone is one a crashed
// Chrome left behind. A lock this can't read the pid from counts as running.
func chromeProfileRunning(profileDir string) bool {
	target, err := os.Readlink(filepath.Join(profileDir, "SingletonLock"))
	if err != nil {
		return false
	}
	pid, err := strconv.Atoi(target[strings.LastIndex(target, "-")+1:])
	if err != nil || pid <= 0 {
		return true
	}
	err = syscall.Kill(pid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}
