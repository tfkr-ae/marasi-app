//go:build !windows

package main

import "os/exec"

// configureRevealCmd needs nothing outside Windows (reveal_file_windows.go).
func configureRevealCmd(*exec.Cmd, revealCall) {}
