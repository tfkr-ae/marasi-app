//go:build linux && !android && !server && (purego || gtk3)

package main

// These builds are for tests only, and turn nothing off.
func interfacesBlocked() string { return cantStayOffline }
