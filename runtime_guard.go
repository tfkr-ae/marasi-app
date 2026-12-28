package main

import (
	"net/http"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// runtimeGuard keeps frames away from Wails' endpoints. Wails runs a call to
// /wails/runtime from whatever sends it, and reads the call from the query
// string when there is no body, so a frame could make one by navigating.
//
// A call must be a POST with x-wails-client-id, which a navigation, a form or
// a no-cors fetch can't set. A sandboxed frame's CORS fetch can: WebKit sends
// it to the app's own scheme without a preflight. It then carries the frame's
// opaque origin ("null"), which nothing under /wails/ answers.
//
// The other endpoints need no more. The stream ones take their session from
// headers, an event payload's address holds a random ID, the rest are
// scripts, and the server build's WebSockets check the Origin themselves.
//
// Android passes no request headers to Go, so its own calls would be refused.
func runtimeGuard(goos string) application.Middleware {
	return func(next http.Handler) http.Handler {
		if goos == "android" {
			return next
		}
		return http.HandlerFunc(func(rw http.ResponseWriter, req *http.Request) {
			// Wails matches these paths exactly, so no cleaned form reaches them.
			fromFrame := strings.HasPrefix(req.URL.Path, "/wails/") && req.Header.Get("Origin") == "null"
			notACall := req.URL.Path == "/wails/runtime" &&
				(req.Method != http.MethodPost || req.Header.Get("x-wails-client-id") == "")
			if fromFrame || notACall {
				http.Error(rw, http.StatusText(http.StatusForbidden), http.StatusForbidden)
				return
			}
			next.ServeHTTP(rw, req)
		})
	}
}
