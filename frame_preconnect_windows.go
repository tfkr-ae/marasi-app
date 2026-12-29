//go:build !server

package main

import (
	"fmt"
	"os"
	"path/filepath"
)

// turnOffFramePreconnect stops WebView2 from connecting ahead of time, before
// Wails starts it. A page's Content Security Policy doesn't cover
// <link rel="preconnect">, and WebView2 also connects to where a frame tries
// to go before it refuses to. So a frame with no network could still reach a
// host whose name carries data. WebView2 has no option for this, only
// Chromium's own preference.
func turnOffFramePreconnect() {
	exe, err := os.Executable()
	if err == nil {
		// Where Wails keeps the profile when WebviewUserDataPath isn't set.
		err = turnOffPreloading(filepath.Join(os.Getenv("AppData"), filepath.Base(exe), "EBWebView", "Default", "Preferences"))
	}
	if err != nil {
		handleWailsError(fmt.Errorf("turning preconnect off: %w", err))
	}
	framePreconnectOff.Store(err == nil)
}
