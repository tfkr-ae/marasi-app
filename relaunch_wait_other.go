//go:build !unix && !windows

package main

import "time"

// waitForExit cannot wait here; no desktop build runs on such a platform.
func waitForExit(int, time.Duration) {}
