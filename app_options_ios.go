//go:build ios

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// modifyOptionsForIOS adjusts the application options for iOS
func modifyOptionsForIOS(opts *application.Options) {
	// Disable signal handlers on iOS to prevent crashes
	opts.DisableDefaultSignalHandler = true
	// The page itself never scrolls (its panes do), so disable web view
	// overscroll bounce: a sideways drag would otherwise move the whole screen.
	opts.IOS.DisableBounce = true
}
