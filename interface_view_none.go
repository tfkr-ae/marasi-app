//go:build server || android || (linux && gtk3)

package main

import (
	"errors"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// The server build's page is in the researcher's own browser, which has only
// frames. Android's page asks its activity (androidNative.js), and the GTK 3
// build is for tests only.
const interfaceViewKind = "frame"

func openNativeView(application.Window, string, string, func(string), func()) (nativeView, error) {
	return nil, errors.New("this build has no views")
}
