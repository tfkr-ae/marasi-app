#!/bin/sh
# The Prettify benchmark: how long a prettified body takes to show in the
# Ledger drawer's editor and how long it holds the UI thread, beside the raw
# text. It runs in headless Chrome and, on macOS, in WKWebView (the app's
# engine there; a small window stays on top while it runs), and writes the figures
# to frontend/prettify-bench/results/. About 25 minutes; arguments go to
# run.js, such as --only json-10mb, --engine webview or --dry (write nothing).
#
# It assumes scripts/bootstrap.sh has run, and needs Chrome (CHROME_BIN, or
# the usual install paths) and, for the webview, swiftc (Xcode's tools). Keep
# the machine otherwise idle, plugged in and awake.
set -eu

cd "$(dirname "$0")/../frontend"

npx vite build --config prettify-bench/vite.config.js
node prettify-bench/run.js "$@"
