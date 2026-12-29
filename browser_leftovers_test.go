package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestClearBrowserLeftovers(t *testing.T) {
	const kept = `"id":13442958140120683001,`
	clipboard := func(setting string) string {
		return `"profile":{"content_settings":{"exceptions":{"clipboard":{"http://wails.localhost:80,*":{"setting":` + setting + `}}}}}`
	}
	for name, tc := range map[string]struct{ before, after string }{
		"the clipboard refused":            {`{` + kept + clipboard("2") + `}`, `{` + kept + `"profile":{"content_settings":{"exceptions":{"clipboard":{}}}}}`},
		"connections ahead of time off":    {`{` + kept + `"net":{"a":1,"network_prediction_options":2}}`, `{` + kept + `"net":{"a":1}}`},
		"the clipboard allowed, as it was": {`{ ` + kept + clipboard("1") + ` }`, `{ ` + kept + clipboard("1") + ` }`},
		"neither, as it was":               {`{ "net": { "a": 1 } }`, `{ "net": { "a": 1 } }`},
	} {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "Preferences")
			if err := os.WriteFile(path, []byte(tc.before), 0o600); err != nil {
				t.Fatal(err)
			}
			if err := clearBrowserLeftovers(path); err != nil {
				t.Fatal(err)
			}
			if got, err := os.ReadFile(path); err != nil || string(got) != tc.after {
				t.Fatalf("got %s (%v), want %s", got, err, tc.after)
			}
		})
	}
	t.Run("no profile yet, and still none", func(t *testing.T) {
		path := filepath.Join(t.TempDir(), "Preferences")
		if err := clearBrowserLeftovers(path); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("made one: %v", err)
		}
	})
}
