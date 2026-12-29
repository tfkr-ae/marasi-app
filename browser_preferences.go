package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
)

// neverPreload is Chromium's "never" for the pages and connections it opens
// ahead of time (net.network_prediction_options).
const neverPreload = 2

// turnOffPreloading makes the Chromium profile whose preferences are at path
// open no connection ahead of time, and forgets a refusal of the clipboard: the
// nightlies of 28 and 29 December 2026 refused it to the app's own page, and
// the browser saved that. It creates the file for a profile not
// made yet, and changes nothing once the setting is there. No browser may have
// the profile open: it would write its own copy back.
func turnOffPreloading(path string) error {
	raw, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	preferences := map[string]any{}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	// Some are integers no float64 can hold.
	decoder.UseNumber()
	if decoder.Decode(&preferences) != nil || preferences == nil {
		// The browser drops a file it can't read, too.
		preferences = map[string]any{}
	}
	forgot := forgetClipboardRefusal(preferences)
	network, ok := preferences["net"].(map[string]any)
	if !ok {
		network = map[string]any{}
		preferences["net"] = network
	}
	if value, ok := network["network_prediction_options"].(json.Number); ok && value == "2" && !forgot {
		return nil
	}
	network["network_prediction_options"] = neverPreload
	changed, err := json.Marshal(preferences)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	next := path + ".marasi"
	if err := os.WriteFile(next, changed, 0o600); err != nil {
		return err
	}
	return os.Rename(next, path)
}

// forgetClipboardRefusal has the app's page asked about anew, and says whether
// it was refused.
func forgetClipboardRefusal(preferences map[string]any) bool {
	at := preferences
	for _, key := range []string{"profile", "content_settings", "exceptions", "clipboard"} {
		at, _ = at[key].(map[string]any)
	}
	const page = "http://wails.localhost:80,*"
	saved, _ := at[page].(map[string]any)
	if value, ok := saved["setting"].(json.Number); !ok || value != "2" {
		return false
	}
	delete(at, page)
	return true
}
