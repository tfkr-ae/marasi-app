package main

import (
	"errors"
	"sync"
)

// WebViewNetwork is which addresses the web view may reach: any while Closed
// is false, else only Origins, each scheme://host:port.
type WebViewNetwork struct {
	Closed  bool     `json:"closed"`
	Origins []string `json:"origins"`
	// Page and Turn order the messages. The limit outlives the page, whose
	// last message could otherwise land after a later page's first.
	Page int `json:"page"`
	Turn int `json:"turn"`
}

// webViewLimit is the latest message, and lets one through at a time.
type webViewLimit struct {
	mu   sync.Mutex
	last WebViewNetwork
}

// set applies network, unless a later one already was.
func (l *webViewLimit) set(network WebViewNetwork, apply func(WebViewNetwork) error) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if network.Page < l.last.Page || (network.Page == l.last.Page && network.Turn <= l.last.Turn) {
		return errors.New("a later page has set the web view's network")
	}
	l.last = network
	return apply(network)
}

var webViewNetwork webViewLimit

// LimitWebViewNetwork closes the iOS web view to all but the page's Marasi
// services before an extension's interface runs in it, or opens it again
// after the last (webview_network_ios.m). It does nothing on the desktops, which turn
// connections ahead of time off (frame_webrtc_*.go,
// frame_preconnect_windows.go). Android's page asks MainActivity itself, with
// marasiNative.
func (a *App) LimitWebViewNetwork(network WebViewNetwork) error {
	return webViewNetwork.set(network, limitWebViewNetwork)
}
