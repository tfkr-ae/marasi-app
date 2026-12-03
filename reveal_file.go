package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	goruntime "runtime"
	"strings"
)

// revealCall is a command that shows a file in the system file manager.
// ignoreExit is set where the file manager's exit code means nothing
// (Explorer exits 1 after a successful /select).
type revealCall struct {
	name       string
	args       []string
	ignoreExit bool
}

// revealLogEnv, when set in a -tags server build, names a file each reveal
// is appended to instead of opening a file manager, which the headless
// verification (verify-marasi) cannot see. Release builds never read it.
const revealLogEnv = "MARASI_REVEAL_LOG"

// revealCommand is the command that reveals path on goos: Finder's reveal on
// macOS, Explorer's select on Windows, and elsewhere the containing folder
// through the desktop opener.
func revealCommand(goos, path string) revealCall {
	switch goos {
	case "darwin":
		return revealCall{name: "/usr/bin/open", args: []string{"-R", path}}
	case "windows":
		return revealCall{name: "explorer.exe", args: []string{"/select," + path}, ignoreExit: true}
	default:
		return revealCall{name: "xdg-open", args: []string{filepath.Dir(path)}}
	}
}

// RevealProjectFile shows the project file at path in the system file
// manager. It refuses anything but an existing .marasi file given by its
// absolute path, and on mobile, where the app has no files of its own to
// show.
func (a *App) RevealProjectFile(path string) error {
	if mobileApp {
		return errors.New("showing a project file needs the desktop app")
	}
	if !filepath.IsAbs(path) || !strings.EqualFold(filepath.Ext(path), ".marasi") {
		return fmt.Errorf("%q is not a project file", path)
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return fmt.Errorf("%q is not a project file on this machine", path)
	}
	return a.revealFile(revealCommand(goruntime.GOOS, filepath.Clean(path)))
}

// serverReveal is a server build's reveal: it appends each command line to
// the file at log, or runs the command when log is empty.
func serverReveal(log string) func(revealCall) error {
	if log == "" {
		return runReveal
	}
	return func(call revealCall) error {
		file, err := os.OpenFile(log, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		if err != nil {
			return err
		}
		defer file.Close()
		_, err = fmt.Fprintln(file, strings.Join(append([]string{call.name}, call.args...), " "))
		return err
	}
}

// runReveal runs a reveal command.
func runReveal(call revealCall) error {
	cmd := exec.Command(call.name, call.args...)
	configureRevealCmd(cmd, call)
	out, err := cmd.CombinedOutput()
	var exit *exec.ExitError
	if errors.As(err, &exit) && call.ignoreExit {
		return nil
	}
	if err != nil {
		if text := strings.TrimSpace(string(out)); text != "" {
			return fmt.Errorf("showing the project file failed: %s", text)
		}
		return fmt.Errorf("showing the project file failed: %w", err)
	}
	return nil
}
