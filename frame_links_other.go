//go:build server || ios || android || (linux && (purego || gtk3))

package main

// keepLinksOfInterfaces is for the desktops.
func keepLinksOfInterfaces(bool) {}
