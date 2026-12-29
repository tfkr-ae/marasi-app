## Go commands

Run Go commands as `GOWORK=off go …`. Agent worktrees can sit inside a checkout whose parent `go.work` excludes this module, and `go` then fails with "main module … does not contain package". A fresh worktree runs `scripts/bootstrap.sh` first, to create `frontend/build` and `frontend/node_modules`, install `wails3` at the version `go.mod` pins, and generate the Wails v3 bindings in `frontend/src/lib/bindings`.

## New features

The app is one surface of Marasi; the others are the control API, CLI, MCP tools, Lua API and agent guidance. When a feature adds something Marasi itself should do or store, plan it for those too, and name in the PR what Marasi still needs. Work that is only presentation stays here.

## Checks

Run `scripts/check.sh` before you commit; CI runs the same script. It runs `go vet`, the Go tests, `npm test` and `npm run check` (svelte-check, errors only). The Go and frontend halves run at once; `scripts/check.sh go` or `scripts/check.sh frontend` runs one.

`npm test` runs every test file in one process, so a test that changes a global (`globalThis`, `process.env`) must restore it. A test that a function reads its input once measures CPU time with `cpuMs`, never wall time, and one of code that waits runs on mock time with `timed` (both in `frontend/src/lib/testTime.js`). CodeMirror tests that read `foldable()` or `syntaxTree()` parse the whole document with `parsed()` (`frontend/src/lib/httpHighlight/testParse.js`).

## Testing

Keep the suite fast and free of junk:

- Extend an existing test before adding a new one. Don't add a second test that exercises the same branch through a thin wrapper or a different mock shape.
- When you remove a feature, delete its tests. Don't add tombstone assertions that a removed field, config key, or menu item is still absent unless an active migration depends on it.
- Don't test third-party libraries, the Go stdlib, or invariants the Go compiler already proves.
- Every test must fail if the behavior it guards is broken.
- Don't let Go tests fall back to `PATH` or host state; stub external commands (`runCLI`, `localProxyListener`).
- `frontend/src/lib/testHygiene.test.js` enforces the timing/sleep/parse rules above, and CI fails any JS test over 1500 ms (`scripts/js-test-budget.mjs`).

`scripts/check-tools.sh` is separate: the tool contract checks for the pinned CyberChef and Excalidraw, in headless Chrome through a test-only harness (`frontend/tool-harness`), plus their licences. Run it before bumping either pin and after changing the adapter, the tool pages or the cards; CI runs it on such pull requests and nightly (`.github/workflows/tools.yml`).

`scripts/check-interfaces.sh` is separate too: the end-to-end checks of rig interfaces, in headless Chrome against a real Marasi service, with the example and hostile rigs (`frontend/interface-checks`). Run it after changing the sandbox, the bridge or the SDK, and before a Marasi or Wails update; CI runs it on such pull requests and nightly (`.github/workflows/interfaces.yml`).

`scripts/check-views.sh` checks the native web views those interfaces run in, which that build has none of: a real window on this system, looked at pixel by pixel. Run it after changing `interface_view*.go`, and before a Wails update; the same workflow runs it on macOS, Windows and Linux.

`scripts/check-prettify.sh` is separate too: the conformance suites for the app's formatters (`frontend/src/lib/prettify`), downloaded at pinned commits. Run it after changing a formatter; CI runs it on such pull requests and nightly (`.github/workflows/prettify.yml`).

## Building the app

The app runs on Wails v3, built through its Taskfile scaffold (`Taskfile.yml` and `build/`); there is no `wails.json`. `wails3 build` builds `bin/marasi-app`, and on macOS `wails3 package` builds `bin/marasi-app.app`. Set `CHANNEL`, `VERSION` and `SIGNING_PUBLIC_KEY` in the environment for a release build; without them it is a development build. Pass extra build tags with `wails3 build -tags a,b`. Don't run `wails3 update build-assets`: it overwrites the hand-kept `build/darwin/Info.plist` and the Windows assets.

## Code maps

Maps live in `docs/agents/maps/`. Read the map there before you change or ask about:

- `ledger.md`: the Ledger page, its row menu, drawer, bulk changes, sitemap or live traffic.
- `launchpad.md`: the Launchpad page, its entry menu, launches and their pending state, or unsaved drafts.
- `logbook.md`: the Logbook page, its outline, filters, record view, inline fixes, the finding and test case modal and its edit session, or report export.
- `checkpoint.md`: the Checkpoint page, its held items, edits, bulk Forward and Drop, the rail badge, or the interception rules.
- `extensions.md`: the Rigging page, its store and tokens, a rig's settings, API keys, logs, saved data or uninstall, the Rig library, or a rig's interface: its page, sandbox, bridge and SDK.
- `keybindings-and-menus.md`: a shortcut, a ⌘K menu item, the action catalog, menu contexts, or keybinding profiles.
- `project-open.md`: startup, the scratchpad, opening or switching a project, or the opening screen.
- `updates.md`: checking for, installing or relaunching into an update, channels, signing, or the release workflows.
- `ui.md`: which component draws a screen, the app rail, the Marasi menu, a modal or an editor, which text size to use, Prettify, or the mobile (iOS and Android) layout.
- `tools.md`: the CyberChef or Excalidraw page, the CyberChef adapter, the Excalidraw island, cards, Drawings and Recipes (`toolDocuments`), or the tools' licences.
- `marasi-service.md`: the service client, the connection store, the Go shell and its Wails bindings, events, coded errors, app or per-project settings, or the Marasi CLI, the local instance and Marasi's source.

## Agent skills

### Issue tracker

Issues live as markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
