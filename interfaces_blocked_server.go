//go:build server

package main

import "os"

// The server build's page is in the researcher's own browser, which the app
// can't change. The checks set MARASI_INTERFACES_BLOCKED to a reason
// (interface-checks/cases/blocked.js).
func interfacesBlocked() string { return os.Getenv("MARASI_INTERFACES_BLOCKED") }
