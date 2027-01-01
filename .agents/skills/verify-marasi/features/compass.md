# Scope management

## Sub-features

- The rules table: every scope rule of the open project under Exclude, Include and Global, each as one readable pattern with its owner and note
- Live updates from `scope.updated` (another client, an extension, the CLI)
- Filter rules… in the toolbar
- The toolbar's Scope on/off switch and Unmatched menu (the default policy), the scope-off line, the Include header's No effect note, and each rule's On box
- The Test strip: a URL's verdict from `POST /scope/check`, and the deciding rule marked in the table

Compass is not a Lua extension and has no editor (GLOSSARY **Compass**).

## How to get to it (user POV)

Select the rail item titled `Compass` or press `Command+3` (its key follows the rail order). The page root is `[data-testid=compass]`; the table is `[data-testid=scope-rules]`, with one `tbody[data-section=exclude|include|global]` per section and `tr[data-rule-id=<id>]` per rule. Each section's header is a `button[aria-expanded]` that folds it; Global starts folded. The filter is `input[aria-label="Filter rules"]`. A rule's raw patterns are the `title` of its pattern. The Test strip is `[data-testid=scope-test]` with `input[aria-label="URL to test"]`; its verdict is `[data-testid=scope-verdict]` (In scope / Out of scope, plus "· scope off" while scope is switched off; its `title` is the URL the service tested), and the deciding row shows "decides". The check waits 300 ms after typing.

The Scope switch is `[data-testid=compass-scope-switch] [role=switch]` (read `aria-checked`; its label reads Scope on or Scope off). While it is off, `[data-testid=compass-scope-off]` reads "Scope is off · everything is captured" and the rules dim. The Unmatched menu (the default policy) is `#compassPolicyButton` (its badge reads In scope or Out of scope; `disabled` while scope is off), opening `#compassPolicyPanel` with In scope and Out of scope buttons. While unmatched requests are in scope and an Include rule is on, the Include header shows `[data-testid=compass-includes-idle]` (No effect, and `Make out of scope`, which sets the default policy to out). A fresh project's default policy is in, so adding an Include rule shows it. Each rule's On box is `tr[data-rule-id=<id>] input[type=checkbox]`; a rule that is off has `text-dim-40` on its row. Each writes to the service (`POST /scope/enabled`, `/scope/default`, `/scope/rules/{id}` with only `enabled`); prove it with `GET /scope` after the click.

The rule modal is `[data-testid=rule-modal]`, opened by New rule (`[data-testid=compass-new-rule]`), a row's click (click a `td` other than the first, which holds the On box) and the Test strip's `Add rule…`. From URL is its `input[placeholder^="https://api"]`, the Note its `input:not([placeholder])`; the pattern editors are `[data-pattern=host|port|path|scheme]` (click, `cmd+a`, `insert`). A pattern the dry-run check refuses shows `[data-testid=pattern-error]` and a `.rx-error` underline; `[data-testid=rule-match]` is the Matches / Doesn't match line. A new rule's footer has Cancel, Exclude and Include; an edited rule has the Exclude/Include choice `[data-testid=rule-action]` (`role=radio` buttons) above the fields and a footer Save (`[data-testid=rule-save]`). A sequence that opens the modal must close it again (Save, Cancel or Escape) before it ends, or the next drive is refused. A locked rule shows `[data-testid=rule-locked]` and a footer `Close` (scope the click with `"within":"footer"`: the header's X is also labelled Close). A rig's rule: pack a rig with permission `scope:write` whose `routes.lua` is `return { add = function() marasi:scope():add_rule({action = "exclude", host = "tracker\\.test"}) return {} end }` (`add_rule` works only in routes, not hooks), then `marasi rig install --file`, `rig approve <package>` and `rig call <package> add` (see [extensions.md](extensions.md)). The locked rule's modal reads `From the <rig> rig: on/off only.` An orphaned copy: add a global (`POST /scope/globals`), `project open --name other` with the CLI, delete the global there, then `project open --name scratchpad`.

Global rules: the Global header's `Reset built-ins` (`[data-testid=scope-reset-builtins]`, toast "Built-ins reset") restores the shipped noise rules (`POST /scope/globals/reset`); prove it by deleting one first (`DELETE /scope/globals/<id>`). Settings › Scope (`nav[aria-label="Settings sections"] button` with text `Scope`, root `[data-testid=settings-scope]`) lists this machine's globals in the same table, unfolded, with `[data-testid=settings-scope-new-rule]` and the same Reset built-ins. The modal there reads "New global rule"/"Edit global rule"; scope its footer clicks with `"within":"[data-testid=rule-modal] footer"`, since the table's action squares are titled Exclude and Include. A row's On box (`aria-label` "On in a new project" or "Off in a new project") writes the global's own `enabled`; the project's copy keeps its own. A global added with curl (`POST /scope/globals`) shows in the open section without a refresh. Compass reads the scope only when the project loads, and its Global section folds again on each visit, so after a Settings change click `[data-section=global] button[aria-expanded=false]` and wait for the change: it arrived through `scope.updated`.

Shortcuts: the menu context `compass` in `frontend/src/lib/keybindings/catalog.js` holds New Rule (`⌘N`, opens the rule modal; `⌘N` closes it again), Filter Rules (`⌘F`, focuses the filter) and Test URL (`⌘T`, focuses the Test strip's field); they also run with focus in either field. The Marasi menu (`⌘K`) on the page lists them with their current keys. On Linux Chrome keeps `Ctrl+N` and `Ctrl+T`, so drive those two from the menu there.

## Driving it with Chrome CDP

Run `scripts/drive.sh compass` for route proof. Change the scope behind the open page through the control API (see "Driving the service from outside" in `SKILL.md`), then wait for the change:

```bash
curl -H "Authorization: Bearer $(cat "$MARASI_VERIFY_STATE_DIR/service-password")" -H 'Content-Type: application/json' \
  -X POST "$(cat "$MARASI_VERIFY_STATE_DIR/control-url")/scope/rules" \
  -d '{"action":"exclude","host":"(.*\\.)?acme\\.test","path":"/admin(/.*)?","note":"added while Compass is open"}'
```

```json
{"name":"live-change","steps":[
 {"waitText":"added while Compass is open"},
 {"click":"[data-section=global] button[aria-expanded]"},{"waitText":"Built-in"},
 {"click":"input[aria-label=\"Filter rules\"]"},{"insert":"admin"},{"waitNoText":"Built-in"}]}
```

`POST /scope/rules/{id}` with `{"enabled":false}` dims a rule; `GET /scope` lists the ids.

## Phone width

The server build always reports a desktop OS, so `phoneWidth` never turns on in the drives above. To check the phone layout (Compass and Settings › Scope), build with a temporary, uncommitted copy of the prototype's `?phone=1` override (`git show 967dc35e:frontend/src/lib/platform.js`, plus `+layout.svelte`'s `readConfig().then(() => nativeMobileCheck)`, so connections still start as the desktop's), then open a second Chrome tab on `<app url>/?phone=1` with `Emulation.setDeviceMetricsOverride` 390×844 `mobile: true` and touch emulation, and drive it with touch events over CDP. The same selectors hold on the phone (`data-rule-id` is on each two-line row, `[data-section=…] button[aria-expanded]` on each header). Keep that tab apart from the launch page, which doctor still checks at 1600×900, and revert the override before committing.

## Gotchas

- A fresh project already holds the built-in global copies (Chrome noise), so Global counts 9 before any rule is added.
- The page reads the scope when the project loads, not when Compass opens, so a change made before the page is shown is already there; to prove the live path, change the scope while Compass is open.
- The Marasi CLI must have the stored scope (marasi PR #140 or later). An older CLI answers `GET /scope` with `default_allow`, `include` and `exclude`, and the table stays empty.
