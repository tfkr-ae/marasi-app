//go:build !server

package main

import (
	_ "embed"
	"fmt"
	"net/http"
	"reflect"
	"strconv"
	"sync"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed resources/frames/webrtc_off.js
var frameWebRTCOff string

// turnOffFrameWebRTC removes WebRTC from every frame with a script that runs
// at document start. The browser switch that should do it,
// --force-webrtc-ip-handling-policy=disable_non_proxied_udp, stopped no packet
// in WebView2 159.
//
// Wails has no option for such a script, so it is added to a window's web view
// when the window asks for a page, before the page is served. A web view Wails
// rebuilds after a crash asks again, and so gets it too.
func turnOffFrameWebRTC(opts *application.Options) {
	var mu sync.Mutex
	scripted := map[uint]unsafe.Pointer{}
	opts.Assets.Middleware = application.ChainMiddleware(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// Every new web view loads windowURL first, which is always "/".
			if r.URL.Path == "/" {
				mu.Lock()
				err := addFrameScript(r.Header.Get("x-wails-window-id"), scripted)
				mu.Unlock()
				if err != nil {
					handleWailsError(fmt.Errorf("turning WebRTC off in frames: %w", err))
					http.Error(w, "WebRTC could not be turned off in frames", http.StatusInternalServerError)
					return
				}
			}
			next.ServeHTTP(w, r)
		})
	}, middlewareOrNone(opts.Assets.Middleware))
}

// middlewareOrNone is middleware, or one that changes nothing for nil.
func middlewareOrNone(middleware application.Middleware) application.Middleware {
	if middleware == nil {
		return func(next http.Handler) http.Handler { return next }
	}
	return middleware
}

// addFrameScript adds the script to the web view of the window with this id,
// unless scripted says that web view has it.
func addFrameScript(windowID string, scripted map[uint]unsafe.Pointer) error {
	id, err := strconv.ParseUint(windowID, 10, 0)
	if err != nil {
		return err
	}
	window, ok := application.Get().Window.GetByID(uint(id))
	if !ok {
		return fmt.Errorf("no window %d", id)
	}
	return application.InvokeSyncWithError(func() error {
		// WebviewWindow.impl.chromium, *edge.Chromium in a Wails package the
		// app can't import. TestWailsKeepsTheWebViewFrameScriptsNeed fails
		// when a Wails update moves it.
		impl := reflect.ValueOf(window).Elem().FieldByName("impl")
		if !impl.IsValid() || impl.IsNil() {
			return fmt.Errorf("window %d has no web view", id)
		}
		field := impl.Elem().Elem().FieldByName("chromium")
		if !field.IsValid() || field.IsNil() {
			return fmt.Errorf("window %d has no web view", id)
		}
		webView := field.UnsafePointer()
		if scripted[uint(id)] == webView {
			return nil
		}
		// A value read from an unexported field can't be called.
		chromium, ok := reflect.NewAt(field.Type().Elem(), webView).Interface().(interface{ Init(string) })
		if !ok {
			return fmt.Errorf("window %d's web view takes no script", id)
		}
		chromium.Init(frameWebRTCOff)
		err := keepFrameLinksIn(field)
		if err != nil {
			handleWailsError(fmt.Errorf("keeping links in frames: %w", err))
		}
		frameLinksKept.Store(err == nil)
		scripted[uint(id)] = webView
		return nil
	})
}
