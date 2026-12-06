package main

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

// An update relaunch (relaunchIfRestarting) starts the new build while the
// old copy is still shutting down and holding Wails' single instance lock,
// which goes only when that process exits (on Windows and Linux) or at the
// very end of its shutdown (on macOS). The new build would see the lock
// held, hand off to the old copy and exit, leaving no Marasi running. So the
// relaunch names the old copy's process, and the new build waits for it to
// exit before it takes the lock.

// relaunchFlag names the process a relaunched build waits for.
const relaunchFlag = "--relaunch-after="

// previousCopyTimeout is how long a relaunched build waits for the old copy
// before it starts anyway.
const previousCopyTimeout = 30 * time.Second

// relaunchArgsFor is the arguments a relaunch passes the new build so it
// waits for the process pid.
func relaunchArgsFor(pid int) []string {
	return []string{fmt.Sprintf("%s%d", relaunchFlag, pid)}
}

// waitForPreviousCopy waits, at most timeout, for the process args name
// with relaunchFlag to exit. Without the flag it returns at once.
func waitForPreviousCopy(args []string, timeout time.Duration) {
	for _, arg := range args {
		value, ok := strings.CutPrefix(arg, relaunchFlag)
		if !ok {
			continue
		}
		if pid, err := strconv.Atoi(value); err == nil && pid > 0 {
			waitForExit(pid, timeout)
		}
		return
	}
}
