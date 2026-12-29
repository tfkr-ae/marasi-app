package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
)

// platformOpenAddress opens a web address where Wails' Browser.OpenURL can't:
// it runs a command, which iOS and Android have none of
// (open_link_ios.go, open_link_android.go). On desktop it is nil.
var platformOpenAddress func(address string) error

// OpenLink opens address in the default browser. It takes only an absolute
// http or https address: the system would open any other kind with whatever
// program claims it.
func (a *App) OpenLink(address string) error {
	parsed, err := url.Parse(address)
	if err != nil {
		return errors.New("this isn't a web address")
	}
	scheme := strings.ToLower(parsed.Scheme)
	if (scheme != "http" && scheme != "https") || parsed.Host == "" || strings.ContainsAny(address, " \t\r\n\"") {
		return errors.New("this isn't a web address")
	}
	return a.openAddress(address)
}

// CopyText puts text on the clipboard, for a copy that the page itself may
// not make: its web view allows one only in the page that was clicked, and an
// extension interface's click is in a frame.
func (a *App) CopyText(text string) error {
	return a.setClipboardText(text)
}

// outsideLogEnv, when set in a -tags server build, names a file. Each address
// opened, text copied and file saved is appended to it instead, one JSON
// object a line, for the headless checks (frontend/interface-checks): a server
// build has no clipboard and no dialogs. Release builds never read it.
const outsideLogEnv = "MARASI_OUTSIDE_LOG"

type outsideLine struct {
	Did     string `json:"did"`
	What    string `json:"what"`
	Content []byte `json:"content,omitempty"`
}

// logOutside makes what leaves the app go to the file at path.
func (a *App) logOutside(path string) {
	log := func(line outsideLine) error {
		file, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		if err != nil {
			return fmt.Errorf("opening %s: %w", path, err)
		}
		defer file.Close()
		return json.NewEncoder(file).Encode(line)
	}
	a.openAddress = func(address string) error { return log(outsideLine{Did: "open", What: address}) }
	a.setClipboardText = func(text string) error { return log(outsideLine{Did: "copy", What: text}) }
	a.shareFile = func(name string, data []byte) (string, error) {
		return name, log(outsideLine{Did: "save", What: name, Content: data})
	}
}
