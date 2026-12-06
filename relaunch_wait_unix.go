//go:build unix

package main

import (
	"errors"
	"syscall"
	"time"
)

// waitForExit polls until process pid is gone, at most timeout.
func waitForExit(pid int, timeout time.Duration) {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if err := syscall.Kill(pid, 0); err != nil && !errors.Is(err, syscall.EPERM) {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
}
