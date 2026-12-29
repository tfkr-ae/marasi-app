//go:build !server

package main

import (
	"log"
	"os"
	"path/filepath"
)

// clearWebViewLeftovers runs before Wails starts WebView2.
func clearWebViewLeftovers() {
	exe, err := os.Executable()
	if err == nil {
		// Where Wails keeps the profile when WebviewUserDataPath isn't set.
		err = clearBrowserLeftovers(filepath.Join(os.Getenv("AppData"), filepath.Base(exe), "EBWebView", "Default", "Preferences"))
	}
	if err != nil {
		log.Printf("[!] clearing what a nightly left in the web view's preferences: %v", err)
	}
}
