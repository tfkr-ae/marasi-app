# Rigging (rigs)

The page is **Rigging** and its items are **rigs**. The route (`/extensions`), the `extension-*` test ids and `drive.sh extensions` keep the old name. The CLI command is `marasi rig`.

## Sub-features

- The dock: This project and Library, search, +, and the saved data of removed copies
- A rig's Overview, Routes and Logs, its switch, settings and API keys
- The approval prompt: after an install or update, from Review, over a shared project, and over kept data
- The strips under the header: Needs approval, the load error, a missing API key, Differs from library
- The Rig library: Add to library, Replace, new projects, Add to project, and per-package Global settings applied to later installs
- Settings › Rigging: the skill download and Approvals with Revoke ([settings.md](settings.md)); `Open in Workshop` ([workshop.md](workshop.md))
- Uninstall with Keep or Delete, then Restore saved data or Start fresh
- Rig actions in the Ledger, Launchpad, Armory, Logbook and Checkpoint menus, in ⌘K and on the Overview
- Notifications, Mute, and highlights set by hooks
- `marasi rig push`, with and without `--watch`, while the app is open
- A rig's interface: its rail tile (`[data-testid=interface-tile]`), its page, and the prompt before its first run on this device (`[data-testid=approve-interface]`), which a rig approved from the CLI always shows. `scripts/check-interfaces.sh` covers the rest

## How to get to it (user POV)

Select the rail item `Rigging`. While rigs wait, its title reads `Rigging · N need(s) approval` and it has a badge (`[data-testid=extensions-badge]`). The page root is `[data-testid=extensions-page]`.

- **Dock.** Rows are `[data-testid=extension-row]`. + opens a file picker and adds its hidden input, `[data-testid=extension-file]`, to the body until a file is picked: in This project it installs, in Library it only saves the file. Kept data of removed copies is `[data-testid=saved-data]`, at the foot of This project.
- **Workspace.** `[data-testid=extension-header]`, `[data-testid=extension-status]`, one `[data-testid=extension-strip]` per strip, then the tabs. Settings are `[data-testid=extension-settings]`, fields named by their key (`input[name=header]`), with `Reset <label>` once changed. The Routes tab is `[data-testid=extension-routes]` with `select[aria-label=Route]`, `[data-testid=route-status]` and `[data-testid=route-error]`; logs are `[data-testid=extension-logs]`.
- **Approval prompt.** `[data-testid=approve-extension]`. Values to check show `[data-testid=setting-default]` in the warning colour. The header's `[aria-label=Uninstall]` opens `[data-testid=uninstall-extension]` (`Delete` or `Keep` the saved data, then `Uninstall`). This project | Library are `.dock-segments button`s. A library package shows Global settings (`input[name=<key>]`, `N global override(s)`, reset per key and all) and `Add to project` or `Open in project`.

Shortcuts: `⌘S` searches and `⌘\` toggles the sidebar (context `extensions` in `frontend/src/lib/keybindings/catalog.js`); ↑ and ↓ move the selection.

## Test rigs

The CLI's Marasi source has `examples/rigs/auto-highlighter` (the CLI source is the module `go list -m -f '{{.Dir}}' github.com/tfkr-ae/marasi` names): settings, a request hook, an action on requests and a project action. Pack it outside the checkout (`marasi rig pack DIR -o FILE.marasi-rig`, which needs no service). Write a small second one for what it can't show:

- **Notifications:** `marasi:emit("notify", { message = "…", open = { type = "query", query = "…" } })` in a hook or route.
- **A highlight that a response hook clears:** `request:set_highlight(5)` in `request`, `response:set_highlight(nil)` in `response`. Have the origin wait about 1.5 s, or the row is never seen highlighted.
- **An action that opens a launchpad:** `marasi:launchpad():create(name)`, `:link(l.id, id)`, then return `open = { type = "launchpad", id = l.id }` (`launchpad:write`).
- **An action that outlasts the page:** `marasi.utils:sleep(3000)` in its route.
- **Saved data:** `marasi:documents():create("note", { name = "One", body = { a = 1 } })` in a route.
- **Logs:** `print(…)`. `marasi:log(…)` goes to the proxy log on Home instead.
- **A load error:** Marasi checks a package the way it loads it, so one that always fails can't be packed. Fail by chance at the top of `hooks.lua` (`if math.random() < 0.3 then error("…") end`), pack until it succeeds, approve, then turn it off and on until the error strip shows.

## Driving it with Chrome CDP

Run `scripts/drive.sh extensions` for route proof. The driver has no step for a file input. Install from the CLI and press Review:

```bash
"$MARASI_VERIFY_STATE_DIR"/bin/marasi --config-dir "$MARASI_VERIFY_STATE_DIR"/marasi rig install --file auto-highlighter.marasi-rig
```

```json
{"name":"review-approve","steps":[
 {"click":"[data-testid=extension-row]","hasText":"Auto Highlighter"},{"waitText":"Needs approval","within":"[data-testid=extension-strip]"},
 {"text":"Review","within":"[data-testid=extension-strip]"},{"waitSelector":"[data-testid=approve-extension]"},
 {"click":"[data-testid=approve-extension] input[name=highlight]"},{"key":"cmd+a"},{"insert":"4"},{"key":"tab"},
 {"waitText":"Default: 3","within":"[data-testid=approve-extension]"},
 {"text":"Approve and start"},{"waitNoSelector":"[data-testid=approve-extension]"},
 {"waitText":"Running","within":"[data-testid=extension-status]"}]}
```

To prove that an install in this client opens the prompt by itself, give the file to + over CDP: `Page.setInterceptFileChooserDialog`, press +, `DOM.querySelector` for `[data-testid=extension-file]`, then `DOM.setFileInputFiles` with its `nodeId` and the path.

Then send a request with an `Authorization` header through the proxy: its Ledger row gets highlight 4 as it arrives. Right-click a row for its actions:

```json
{"name":"run-action","steps":[
 {"click":".ledger-row","hasText":"/plain","button":"right"},{"waitSelector":".ledger-row-menu"},
 {"hover":".ledger-row-menu [data-menu-item=extensions]"},{"waitSelector":".ledger-row-submenu"},
 {"click":".ledger-row-submenu [role=menuitem]","hasText":"Highlight"},
 {"waitText":"Auto Highlighter: Highlighted 1 request"},{"waitNoSelector":".ledger-row-menu"}]}
```

- **Above 1,000 items.** Capture 1,100 requests, query them, press `⌘A` and right-click a row: Rigs is off and reads `Up to 1,000 at a time`.
- **Leaving.** Run a slow project action, change page: `<action> is still running`, then the result as a toast with Show, even once back.
- **Armory.** Group a run by Status and right-click the group's header; and open a request, then the rail's `.armory-drawer-actions`. Both have Rigs.

### push --watch

Watch the page for anything shown only briefly before you start:

```js
window.__bad = []; new MutationObserver(() => {
  if (document.querySelector("[data-testid=approve-extension], [data-testid=extensions-badge]") || document.body.textContent.includes("Needs approval")) __bad.push(Date.now());
}).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
```

Run `marasi rig push DIR --watch` in the background, wait for each version in the header, and save: a new version, a new permission (the terminal prints `new permission: …`), and Lua that doesn't parse (the terminal prints the error, and the page keeps the last version, Running). `__bad` stays empty. Stop it with an interrupt. A one-off push of a new version shows Needs approval and opens nothing.

### A shared project

Make one on a second config dir, whose instance has its own approvals: start a service there with `--config-dir /tmp/other --port <free>`, install the rigs, `rig approve <id> --set webhook=https://…`, `PUT /checkpoint/script` over its socket (`curl --unix-socket /tmp/other/instances/default.sock http://x/checkpoint/script`), `project export <state dir>/marasi/projects/shared.marasi`, and stop it. Then `project open --name shared` on the verified instance. Expect the badge, exactly one toast (`2 rigs need approval`), no prompt, the changed values marked in the prompt, and Checkpoint's `Rules need approval` ([checkpoint.md](checkpoint.md)). Open it once from the Ledger and once from the Rigging page: the page reads the library as the project loads, which used to lose the toast. Export under another name to open it unapproved again.

### A rig's interface

`scripts/check-interfaces.sh` covers interfaces headlessly, and `docs/agents/maps/extensions.md` ("Checking it") says how. To see the example or the hostile one in a verified instance:

```bash
node frontend/interface-checks/packages.js "$MARASI_VERIFY_STATE_DIR"/packages
node frontend/interface-checks/listener.js 24000 127.0.0.1 &   # every hit is a line; "(connected)" alone is a connection opened ahead of time, which the approval warns of
marasi() { "$MARASI_VERIFY_STATE_DIR"/bin/marasi --config-dir "$MARASI_VERIFY_STATE_DIR"/marasi "$@" </dev/null; }
marasi rig push "$MARASI_VERIFY_STATE_DIR"/packages/example
marasi rig push "$MARASI_VERIFY_STATE_DIR"/packages/hostile
marasi rig approve tfkr/interface-example
marasi rig approve tfkr/interface-hostile --set listener=http://127.0.0.1:24000
```

- Each asks once on this device: `[data-testid=interface-tile]`, then Approve and open in `[data-testid=approve-interface]`.
- The interface is in a frame of another origin, so the driver's selectors don't reach inside. Click by coordinates, look at a screenshot, or evaluate in the frame's own CDP context (`evaluateInFrames` in `frontend/tool-checks/chrome.js`).
- `⌘R` is Reload Interface and `⌘E` Manage Extension while it shows. The hostile one tries its next attack at each Reload, and its first line counts them.
- Two things may reach the listener, in this build and in the app: WebRTC, which the hostile page leaves out of its list, and a connection opened ahead of time (`link preconnect`, a refused navigation). The app limits neither; the approval warns of both. Nothing else may.

## Two clients and phone width

Run a second app process on the same instance: copy the server binary, give it its own `HOME`, `WAILS_SERVER_PORT` and headless Chrome, and the same CLI on `PATH` and `MARASI_APP_CLI_CONFIG_DIR`. Each change on one shows on the other. A mute is a Client setting, whose changes Marasi doesn't announce, so the other client goes on showing notifications until it reads its settings again.

The same second client can show the phone layout without a changed build. Before it loads, set a 390×844 mobile viewport (`Emulation.setDeviceMetricsOverride`, again in each CDP session) and answer Wails' question about the OS with `ios`:

```js
// Page.addScriptToEvaluateOnNewDocument
const f = window.fetch;
window.fetch = async (...a) => {
  const r = await f(...a);
  if (!String(a[0]?.url ?? a[0]).includes("/wails/runtime")) return r;
  const t = await r.clone().text();
  return /"OS":"/.test(t) ? new Response(t.replace(/"OS":"[a-z]+"/, '"OS":"ios"'), { status: r.status, headers: r.headers }) : r;
};
```

It then starts no local service: press Enter manually and pair with `control-url` and `service-password` (`[data-testid=add-url]`, `[data-testid=add-password]`). The binary itself is still the desktop's, so the file picker, the keyboard and safe areas need the real iOS and Android apps. On a phone the dock covers the page, Settings is a tab of its own, and Routes has Input and Result tabs. Open a row's menu with a held touch (`Input.dispatchTouchEvent`, about 800 ms).

## Gotchas

- An approved version with no saved data starts without asking, by design, so a second install or push of the same bytes shows no prompt. Change the version, or save something first.
- Shortcuts don't run while a modal is open: to see the prompt in both themes, press Not now, change the theme, and Review again.
- `marasi rig call` reads its input from stdin when that isn't a terminal, and waits: add `</dev/null`.
- A library package with New projects on is in every project you create, running, with the package defaults or its global settings.
- Two Reviews queue two prompts, shown one after the other.
