//go:build !server

package main

import "sync/atomic"

// Whether WebView2's profile says to connect nowhere ahead of time
// (frame_preconnect_windows.go), and whether its web view asks before a menu
// or a drop takes a link somewhere (frame_links_windows.go).
var framePreconnectOff, frameLinksKept atomic.Bool

func interfacesBlocked() string {
	if framePreconnectOff.Load() && frameLinksKept.Load() {
		return ""
	}
	return cantStayOffline
}
