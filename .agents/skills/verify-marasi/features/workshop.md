# Workshop

## Sub-features

- Bench: project and library snippets (script or hook), Run/Stop, run history, one attached Bench hook, Promote to Rig
- Rigs: a rig's package files in an editor, unsaved edits with Revert, Save & Reload, Update library, Export `.marasi-rig`
- The workbench: Preview (a rig's interface), Routes (call a route), Console (rig logs and events)

The code map is the Workshop section of `docs/agents/maps/extensions.md`.

## How to get to it (user POV)

The rail item `Workshop` (after Rigging), Go to `⌘⌥⇧1` (positional: it follows the rail order), or a rig header's `Open in Workshop` in Rigging (`/workshop?mode=rigs&rig=<id>`). The page is `[data-testid=workshop-page]`; `[data-testid=workshop-mode-bench]` and `[data-testid=workshop-mode-rigs]` switch modes (`⌘P`).

## Driving it with Chrome CDP

Run `scripts/drive.sh workshop` for route proof. A script run, from a project with no snippets:

```json
{"name":"bench-run","steps":[
 {"click":"[data-testid=workshop-mode-bench]"},{"click":"[aria-label=\"New snippet\"]"},
 {"click":"[data-testid=workshop-create-form] input"},{"insert":"probe"},
 {"click":"[data-testid=workshop-create-form] button","hasText":"Create"},{"waitSelector":"[data-testid=workshop-run-script]"},
 {"click":"[data-testid=workshop-bench-editor] .cm-content"},{"key":"cmd+a"},{"insert":"print(\"bench-\" .. \"proof\")"},
 {"click":"[data-testid=workshop-run-script]"},{"waitText":"bench-proof","timeoutMs":15000}]}
```

With Auto Highlighter installed and approved ([extensions.md](extensions.md)). Calling its first route with empty input logs a Lua error in Console, which is expected:

```json
{"name":"rigs","steps":[
 {"click":"[data-testid=workshop-mode-rigs]"},{"click":"button","hasText":"Auto Highlighter","nth":1},
 {"waitSelector":"[data-testid=workshop-rigs]"},{"waitSelector":"[data-testid=workshop-rigs-skill]"},
 {"click":"button, [role=tab]","hasText":"Routes"},{"click":"[data-testid=workshop-route-call]"},{"waitSelector":"[data-testid=workshop-route-status]"},
 {"click":"button, [role=tab]","hasText":"Console"},
 {"click":"[data-testid=workshop-rigs] .cm-content","nth":1},{"key":"cmd+a"},{"insert":"return {}"},{"waitSelector":"[data-testid=workshop-rig-dirty-badge]"},
 {"click":"[data-testid=workshop-rig-revert]"},{"text":"Revert","within":"[data-testid=modal]"},{"waitNoSelector":"[data-testid=workshop-rig-dirty-badge]"}]}
```

Never `Save & Reload` a rig another recipe depends on.
