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
// open no connection ahead of time. It creates the file for a profile not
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
	network, ok := preferences["net"].(map[string]any)
	if !ok {
		network = map[string]any{}
		preferences["net"] = network
	}
	if value, ok := network["network_prediction_options"].(json.Number); ok && value == "2" {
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
