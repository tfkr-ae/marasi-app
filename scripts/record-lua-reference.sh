#!/usr/bin/env bash
# Records the Lua API of the Marasi version go.mod pins into
# frontend/src/lib/autocomplete/marasiLuaReference.json: the hooks, the
# reserved Extension event names, the libraries' functions and the types' methods, by name, as Marasi's
# extensions.Reference() lists them, and under "checkpoint" the part of them
# Checkpoint's rules can use. definitions.test.js checks the editor's
# autocomplete (definitions.js, snippets.js) against it, and
# lua_reference_test.go fails when the pin moves without a new recording.
#
# Run it after bumping the marasi pin: scripts/record-lua-reference.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

version="$(GOWORK=off go list -m -f '{{.Version}}' github.com/tfkr-ae/marasi)"
dir="$(GOWORK=off go list -m -f '{{.Dir}}' github.com/tfkr-ae/marasi)"
if [[ -z "$dir" || ! -d "$dir" ]]; then
  GOWORK=off go mod download github.com/tfkr-ae/marasi
  dir="$(GOWORK=off go list -m -f '{{.Dir}}' github.com/tfkr-ae/marasi)"
fi

work="$(mktemp -d)"
trap 'chmod -R u+w "$work" 2>/dev/null; rm -rf "$work"' EXIT

# The module cache is read-only; copy the source so a program can sit in it.
cp -R "$dir/." "$work/marasi"
chmod -R u+w "$work/marasi"
mkdir -p "$work/marasi/cmd/record-lua-reference"
cat > "$work/marasi/extensions/record_checkpoint.go" <<'EOF'
package extensions

import (
	"sort"

	"github.com/Shopify/go-lua"
)

// CheckpointNames lists what the Checkpoint predicate VM offers a script. It
// reads the VM itself: Reference() only covers packaged extensions.
func CheckpointNames() map[string]any {
	l := lua.NewState()
	openCheckpointStandardLibraries(l)
	registerCheckpointPredicateAPI(l)
	libraries := map[string][]string{}
	// walk collects the functions of the table on top of the stack.
	var walk func(path string)
	walk = func(path string) {
		var names []string
		l.PushNil()
		for l.Next(-2) {
			key, _ := l.ToString(-2)
			if l.IsTable(-1) {
				walk(path + "." + key)
			} else {
				names = append(names, key)
			}
			l.Pop(1)
		}
		if len(names) > 0 {
			sort.Strings(names)
			libraries[path] = names
		}
	}
	l.Global("marasi")
	walk("marasi")
	l.Pop(1)
	// A type's __index is a function, so ask it for each method by name.
	types := map[string][]string{}
	for _, t := range Reference().Types {
		lua.MetaTableNamed(l, t.Name)
		if l.IsTable(-1) {
			names := []string{}
			for _, m := range t.Methods {
				l.Field(-1, "__index")
				l.PushNil()
				l.PushString(m.Name)
				l.Call(2, 1)
				if !l.IsNil(-1) {
					names = append(names, m.Name)
				}
				l.Pop(1)
			}
			types[t.Name] = names
		}
		l.Pop(1)
	}
	return map[string]any{
		"hooks":     []string{checkpointHookInterceptRequest, checkpointHookInterceptResponse, checkpointHookInterceptWebSocketMessage, checkpointHookInterceptStreamMessage},
		"libraries": libraries,
		"types":     types,
	}
}
EOF
cat > "$work/marasi/cmd/record-lua-reference/main.go" <<'EOF'
package main

import (
	"encoding/json"
	"os"

	"github.com/tfkr-ae/marasi/extensions"
)

func names(entries []extensions.Entry) []string {
	out := make([]string, 0, len(entries))
	for _, e := range entries {
		out = append(out, e.Name)
	}
	return out
}

func main() {
	ref := extensions.Reference()
	libraries := map[string][]string{}
	for _, l := range ref.Libraries {
		libraries[l.Name] = names(l.Functions)
	}
	types := map[string][]string{}
	for _, t := range ref.Types {
		types[t.Name] = names(t.Methods)
	}
	out := map[string]any{
		"marasi":     os.Args[1],
		"hooks":      names(ref.Hooks),
		"events":     names(ref.Events),
		"globals":    names(ref.Globals),
		"libraries":  libraries,
		"types":      types,
		"checkpoint": extensions.CheckpointNames(),
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	if err := enc.Encode(out); err != nil {
		panic(err)
	}
}
EOF

(cd "$work/marasi" && GOWORK=off GOFLAGS=-mod=mod go run ./cmd/record-lua-reference "$version") \
  > frontend/src/lib/autocomplete/marasiLuaReference.json
echo "recorded the Lua API of marasi $version"
