#!/bin/sh
# The end-to-end checks of extension interfaces, separate from check.sh: the
# app's server build in headless Chrome, against a real Marasi service, with
# the example and hostile extensions (frontend/interface-checks). Run it after
# changing the interface's sandbox, bridge or SDK, and before a Marasi or Wails
# update. CI runs it on such pull requests and nightly
# (.github/workflows/interfaces.yml). Name cases to run only those:
#
#   scripts/check-interfaces.sh hostile
#
# It assumes scripts/bootstrap.sh has run. It needs Chrome (CHROME_BIN, or the
# usual install paths), and uses the Marasi CLI at MARASI_CLI, or builds the
# version go.mod pins.
set -eu

cd "$(dirname "$0")/.."

step() {
	printf '\n==> %s\n' "$1"
}

if [ -z "${MARASI_CLI:-}" ]; then
	version=$(GOWORK=off go list -m -f '{{.Version}}' github.com/tfkr-ae/marasi)
	bin=$PWD/.cache/marasi-$version
	MARASI_CLI=$bin/marasi
	if [ ! -x "$MARASI_CLI" ]; then
		step "build Marasi $version"
		dir=$(GOWORK=off go list -m -f '{{.Dir}}' github.com/tfkr-ae/marasi)
		if [ -z "$dir" ] || [ ! -d "$dir" ]; then
			GOWORK=off go mod download github.com/tfkr-ae/marasi
			dir=$(GOWORK=off go list -m -f '{{.Dir}}' github.com/tfkr-ae/marasi)
		fi
		mkdir -p "$bin"
		# Build from the pinned module directory so replace directives in marasi's go.mod apply.
		(cd "$dir" && GOWORK=off go build -o "$MARASI_CLI" ./cmd/marasi)
	fi
fi
export MARASI_CLI

step 'build the app'
# npm install can rewrite the lockfile, which a check must not.
lock=$(mktemp)
cp frontend/package-lock.json "$lock"
trap 'cp "$lock" frontend/package-lock.json; rm -f "$lock"' EXIT
# Without cgo, Linux needs no GTK or WebKit for the server build.
if [ "$(uname -s)" = Linux ]; then export CGO_ENABLED="${CGO_ENABLED:-0}"; fi
wails3 task build:server DEV=true

step 'interface checks'
node frontend/interface-checks/run.js "$@"
