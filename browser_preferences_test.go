package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestTurnOffPreloadingKeepsTheOtherPreferences(t *testing.T) {
	for name, tc := range map[string]struct{ before, after string }{
		"no profile yet":   {"", `{"net":{"network_prediction_options":2}}`},
		"a file cut short": {`{"net":`, `{"net":{"network_prediction_options":2}}`},
		"another setting":  {`{"id":13442958140120683001,"net":{"a":1,"network_prediction_options":1}}`, `{"id":13442958140120683001,"net":{"a":1,"network_prediction_options":2}}`},
		"the clipboard refused": {
			`{"net":{"network_prediction_options":2},"profile":{"content_settings":{"exceptions":{"clipboard":{"http://wails.localhost:80,*":{"setting":2}}}}}}`,
			`{"net":{"network_prediction_options":2},"profile":{"content_settings":{"exceptions":{"clipboard":{}}}}}`,
		},
		"already off, as is": {`{ "net": { "network_prediction_options": 2 } }`, `{ "net": { "network_prediction_options": 2 } }`},
	} {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "Default", "Preferences")
			if tc.before != "" {
				if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(tc.before), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			if err := turnOffPreloading(path); err != nil {
				t.Fatal(err)
			}
			got, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			if string(got) != tc.after {
				t.Fatalf("got %s, want %s", got, tc.after)
			}
		})
	}
}
