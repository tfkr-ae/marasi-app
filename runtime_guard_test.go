package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

// Wails reads a call from the query string when a request has no body, so
// each of these would otherwise run one. The client ID header stands for the
// app's own page: no navigation or form can set it.
func TestRuntimeGuard(t *testing.T) {
	const call = "/wails/runtime?object=1&method=0&args=%7B%22text%22%3A%22x%22%7D"
	const app = "wails://localhost"
	cases := []struct {
		name, os, method, target, clientID, origin string
		reaches                                    bool
	}{
		{"the app's call", "darwin", "POST", "/wails/runtime", "id", app, true},
		{"the app's call without an Origin", "linux", "POST", "/wails/runtime", "id", "", true},
		{"the app's call that WebKitGTK moved into the query", "linux", "POST", call, "id", app, true},
		{"a frame navigating to a call", "darwin", "GET", call, "", "", false},
		{"a frame's form posting a call", "darwin", "POST", call, "", "null", false},
		{"a form posting a call without an Origin", "darwin", "POST", call, "", "", false},
		{"a GET with a client ID", "darwin", "GET", call, "id", app, false},
		{"a frame's fetch with a client ID", "darwin", "POST", "/wails/runtime", "id", "null", false},
		{"a frame's stream", "darwin", "GET", "/wails/stream/poll", "", "null", false},
		{"a frame's event payload", "darwin", "GET", "/wails/eventpayload/00", "", "null", false},
		{"the app's stream", "darwin", "GET", "/wails/stream/poll", "", "", true},
		{"the runtime's script", "darwin", "GET", "/wails/runtime.js", "", "", true},
		{"a frame loading an asset", "darwin", "GET", "/index.html", "", "null", true},
		{"Android, which passes no headers", "android", "POST", call, "", "", true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			reached := false
			wails := http.HandlerFunc(func(http.ResponseWriter, *http.Request) { reached = true })
			req := httptest.NewRequest(tc.method, tc.target, nil)
			if tc.clientID != "" {
				req.Header.Set("x-wails-client-id", tc.clientID)
			}
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			rec := httptest.NewRecorder()
			runtimeGuard(tc.os)(wails).ServeHTTP(rec, req)
			if reached != tc.reaches {
				t.Fatalf("reached Wails = %v, want %v", reached, tc.reaches)
			}
			if !tc.reaches && rec.Code != http.StatusForbidden {
				t.Fatalf("status = %d, want 403", rec.Code)
			}
		})
	}
}
