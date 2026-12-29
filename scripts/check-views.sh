#!/bin/sh
# The check of extension interfaces' native web views, separate from check.sh:
# it opens a real window with real views in it, and looks at the screen. The
# compiler can't check the system calls that make them. Run it after changing
# interface_view*.go, and before a Wails update. CI runs it on such pull
# requests and nightly, on each desktop system (.github/workflows/interfaces.yml).
#
# It assumes scripts/bootstrap.sh has run. On Linux it needs a display (Xvfb
# does) and ImageMagick.
set -eu

cd "$(dirname "$0")/.."
GOWORK=off go test -count=1 -timeout 3m -tags viewcheck -run TestInterfaceViews -v .
