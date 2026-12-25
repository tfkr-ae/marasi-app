//go:build windows

package main

import (
	"os/exec"
	"strings"
	"syscall"
)

// configureRevealCmd writes Explorer's command line by hand: Go would quote
// the whole "/select,<path>" argument when the path has a space, and
// Explorer reads only `/select,"<path>"`.
func configureRevealCmd(cmd *exec.Cmd, call revealCall) {
	path := strings.TrimPrefix(call.args[0], "/select,")
	cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: call.name + ` /select,"` + path + `"`}
}
