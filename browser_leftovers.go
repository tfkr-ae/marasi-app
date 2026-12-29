package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
)

// clearBrowserLeftovers takes out of the Chromium preferences at path what the
// nightlies of 28 and 29 December 2026 left there: the clipboard refused to the
// app's own page, which breaks Paste in Excalidraw's menu for good, and
// connections ahead of time turned off. It changes nothing where neither is, so
// it can go once nobody comes from those. No browser may have the profile open:
// it would write its own copy back.
func clearBrowserLeftovers(path string) error {
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var preferences map[string]any
	decoder := json.NewDecoder(bytes.NewReader(raw))
	// Some are integers no float64 can hold.
	decoder.UseNumber()
	if err := decoder.Decode(&preferences); err != nil {
		return err
	}
	refusals := section(preferences, "profile", "content_settings", "exceptions", "clipboard")
	const page = "http://wails.localhost:80,*"
	refused := isTwo(section(refusals, page)["setting"])
	network := section(preferences, "net")
	offline := isTwo(network["network_prediction_options"])
	if !refused && !offline {
		return nil
	}
	if refused {
		delete(refusals, page)
	}
	if offline {
		delete(network, "network_prediction_options")
	}
	changed, err := json.Marshal(preferences)
	if err != nil {
		return err
	}
	next := path + ".marasi"
	if err := os.WriteFile(next, changed, 0o600); err != nil {
		return err
	}
	return os.Rename(next, path)
}

// section is the object under keys, nil when there is none.
func section(in map[string]any, keys ...string) map[string]any {
	for _, key := range keys {
		in, _ = in[key].(map[string]any)
	}
	return in
}

// isTwo is whether value is Chromium's 2: "block" for a permission, and "never"
// for connections ahead of time.
func isTwo(value any) bool { return value == json.Number("2") }
