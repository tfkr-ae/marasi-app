#!/bin/sh
# Runs every check CI runs: go vet and the Go tests, and the frontend tests
# and svelte-check. `check.sh go` and `check.sh frontend` run one half; CI runs
# each in a job of its own. With no argument both run at once, and the Go
# half's output prints when it ends. It assumes scripts/bootstrap.sh has run
# in this checkout. GO_TEST_FLAGS adds go test flags; CI sets it to -race.
set -eu

cd "$(dirname "$0")/.."

step() {
	printf '\n==> %s\n' "$1"
}

check_go() {
	step 'go vet'
	# shellcheck disable=SC2086 # GO_BUILD_FLAGS holds several flags
	GOWORK=off go vet ${GO_BUILD_FLAGS:-} ./...

	step 'go test'
	# shellcheck disable=SC2086 # GO_BUILD_FLAGS and GO_TEST_FLAGS hold several flags
	GOWORK=off go test ${GO_BUILD_FLAGS:-} ${GO_TEST_FLAGS:-} ./...
}

check_frontend() {
	cd frontend
	types_log=$(mktemp)
	trap 'rm -f "$types_log"' EXIT
	npm run check >"$types_log" 2>&1 &
	types_pid=$!
	failed=0

	step 'npm test'
	if [ -n "${CI:-}" ]; then
		npm test -- \
			--test-reporter=spec --test-reporter-destination=stdout \
			--test-reporter=../scripts/js-test-budget.mjs --test-reporter-destination=stderr || failed=1
	else
		npm test || failed=1
	fi

	step 'npm run check'
	wait "$types_pid" || failed=1
	cat "$types_log"
	[ "$failed" = 0 ]
}

case "${1:-all}" in
go) check_go ;;
frontend) check_frontend ;;
all)
	go_log=$(mktemp)
	trap 'rm -f "$go_log"' EXIT
	sh scripts/check.sh go >"$go_log" 2>&1 &
	go_pid=$!
	failed=0
	sh scripts/check.sh frontend || failed=1
	wait "$go_pid" || failed=1
	cat "$go_log"
	[ "$failed" = 0 ] || { printf '\nChecks failed.\n'; exit 1; }
	;;
*)
	echo "usage: check.sh [go|frontend]" >&2
	exit 2
	;;
esac

printf '\nAll checks passed.\n'
