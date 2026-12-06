package main

import (
	"time"

	"golang.org/x/sys/windows"
)

// waitForExit waits until process pid is gone, at most timeout.
func waitForExit(pid int, timeout time.Duration) {
	process, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		return // gone already, or not ours to wait on
	}
	defer windows.CloseHandle(process)
	_, _ = windows.WaitForSingleObject(process, uint32(timeout/time.Millisecond))
}
