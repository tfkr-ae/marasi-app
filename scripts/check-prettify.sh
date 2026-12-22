#!/bin/sh
# The conformance checks for the app's formatters (frontend/src/lib/prettify),
# separate from check.sh: each format's standard test suite, and real
# scripts, style sheets, SVG files and web pages, prettified and compared by
# a reference parser. The app's own check at run time only sees that nothing but whitespace
# changed, so these are what proves it went in the right places. Any
# difference fails the run. Run it after changing a formatter; CI runs it on
# matching pull requests and nightly (.github/workflows/prettify.yml).
#
# It assumes scripts/bootstrap.sh has run (or npm ci in frontend), and
# downloads the pinned suites and files (frontend/prettify-checks/suites.js and
# bundles.js) into .cache/prettify-suites/ the first time. About three minutes.
set -eu

cd "$(dirname "$0")/../frontend"

node prettify-checks/run.js
# Random and mutated messages, framed and not, through what a text to send goes through.
node prettify-checks/attack.js --rounds 5000
