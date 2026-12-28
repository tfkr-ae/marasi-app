//go:build server || android || (linux && (purego || gtk3))

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// turnOffFrameWebRTC does nothing here: the server build's page is in the
// researcher's own browser, Android does it in MainActivity, and the purego
// and GTK 3 builds are for tests only.
func turnOffFrameWebRTC(*application.Options) {}
