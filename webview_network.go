package main

// WebViewNetwork is which addresses the web view may reach: any while Closed
// is false, else only Origins, each scheme://host:port.
type WebViewNetwork struct {
	Closed  bool     `json:"closed"`
	Origins []string `json:"origins"`
}

// LimitWebViewNetwork closes the iOS web view to all but the page's Marasi
// services before an extension's interface runs in it, or opens it again
// (webview_network_ios.m). It does nothing on the desktops, which turn
// connections ahead of time off (frame_webrtc_*.go,
// frame_preconnect_windows.go). Android's page asks MainActivity itself, with
// marasiNative.
func (a *App) LimitWebViewNetwork(network WebViewNetwork) error {
	return limitWebViewNetwork(network)
}
