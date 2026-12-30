package main

import "fmt"

// Codes the frontend reads from a refused call. Wails passes on only the
// error text, so an error the frontend acts on carries one of these
// (codedError), and frontend/src/lib/errorCodes.js's codeIDs reads it.
const (
	// codeCLIMissing: there is no Marasi CLI at the custom path or on PATH,
	// so the frontend offers to install one.
	codeCLIMissing = "cli_missing"
	// codeInstanceOutdated: the running local instance is an older Marasi
	// than the app needs (it lacks a control route, such as pairing), so
	// the frontend offers to restart it with the app's CLI
	// (RestartLocalInstance). The cause names its version.
	codeInstanceOutdated = "instance_outdated"
	// codeInstanceStartFailed: the local instance wasn't running and the CLI
	// couldn't start it, so nothing runs there; the frontend offers the
	// carried CLI when the installed one is another version.
	codeInstanceStartFailed = "instance_start_failed"
	// codeChromeLaunchFailed: the Chrome launcher couldn't start Chrome,
	// such as when no Chrome executable is found; the frontend shows why.
	codeChromeLaunchFailed = "chrome_launch_failed"
	// codeChromeProfileInUse: the Chrome profile is running for another
	// connection (chrome.go); the cause names the profile and that
	// connection, and the frontend shows it.
	codeChromeProfileInUse = "chrome_profile_in_use"
	// codeChromeProfileInvalid: the Chrome profile's name isn't a directory
	// of its own, such as "." (chrome_config.go).
	codeChromeProfileInvalid = "chrome_profile_invalid"
)

// codedError wraps err with what and code: "<what>: <code>: <err>". The
// frontend's codeIDs and codeCause read it.
func codedError(what, code string, err error) error {
	return fmt.Errorf("%s: %s: %w", what, code, err)
}
