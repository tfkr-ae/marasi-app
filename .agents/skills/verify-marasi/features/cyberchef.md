# CyberChef

## Sub-features

- CyberChef's own UI, built from its pinned tag (`frontend/cyberchef/build.js`) and served by the app at `/tools/cyberchef/`, in a frame the app controls (`ChefFrame.svelte`, `chefAdapter.js`)
- Recipes: persisted per project in Marasi's document store (`marasi-app.recipe`, >512 KiB inputs spilled as Document attachments) as tabs (`toolDocuments`), with New, Switch, Rename, Duplicate, Delete, live multi-client sync, and inline conflict/detached banners (`DocumentStatusBanner.svelte`); falls back to in-memory mode on older 404 services
- Send to CyberChef from any editor but the Ledger query editor, and the Insert panel (traffic only, a click inserts the request), with the From bar (`[data-testid=cyberchef-source-bar]`) over the frame for an input inserted from a pair
- Attach… a recipe (input, operations, output) to a finding or test case as an Artifact
- Marasi's keys inside the frame, CyberChef's own Ctrl+Alt keys, and its Save and Load buttons turned into Rename and Switch

The pin's contract (offline load, every adapter call, ⌘K in the frame, Ctrl+Alt+Space bakes, Save and Load intercepted) is proven by `scripts/check-tools.sh` against the pinned build, not by this map; run it after any bump or adapter change. This map covers the entry points in the real app.

## How to get to it (user POV)

- **Rail**: the item titled `CyberChef`. `drive.sh cyberchef` proves the route (`/cyberchef`, text `Recipe 1`, a fresh project's first recipe).
- **Old links**: `/sveltechef` redirects to `/cyberchef` (`frontend/src/routes/sveltechef/+page.js`).
- **Go to**: `⌘⌥⇧2`, or `⌘K`, `⌥G`, `CyberChef`. `drive.sh dashboard compare "CyberChef" "cmd+alt+shift+2"` proves both land on the same page.
- **Bottom bar More**: phone layouts only, where CyberChef is hidden (it shows from tablet width up, `chefShown` / `CHEF_ACTIONS` in `frontend/src/lib/platform.js`). The server build always reports a desktop OS, so check an iPad simulator for the More entry and an iPhone for its absence (README, out of scope here).
- **⌘K actions**: context `cyberchef` in `frontend/src/lib/keybindings/catalog.js` (Bake `⌘↵`, New `⌘N`, Switch `⌘O`, Rename `⌘⇧R`, Duplicate `⌘⇧C`, Insert Input… `⌘I`, Attach… `⌘⇧A`, Delete `⌘⇧D`).
- **Send to CyberChef**: `⌘⌥C` (`global.send-to-cyberchef`) from a focused editor, the `Send to CyberChef` button beside the Checkpoint, Launchpad and Logbook editors (`SendToChefButton.svelte`), the Ledger drawer rail's button (it sends the last focused editor), a Ledger row's, Launchpad entry's or Logbook linked pair's menu (`[data-menu-item=chef]`, clicking the parent creates a new recipe by default, and its submenu lists `New recipe` and every recipe, putting the request into the one picked with the From bar as Insert gives it; `[data-menu-item=drawing]` beside it is Add to Drawing), or a right-click in an editor (`[data-testid=editor-menu-header]` heads the menu; on a selection it offers Copy and the same Send to CyberChef item — clicking the parent creates a new recipe with the selected text, and the pair's duplicate Send to CyberChef is left out; in an editor that shows a pair, a right-click without a selection opens it too, with the pair's own actions after a divider, see [ledger/drawer.md](ledger/drawer.md); works in modals and the drawer, and Escape closes only the menu). On a phone or tablet a selection in an editor shows `[data-testid=selection-send-to-chef]` at the bottom of the screen (iPad simulator only: the server build is desktop). It goes to `/cyberchef` and fills the open input tab when it is empty, else adds a tab.

The page is the tab strip (`[data-testid=document-tabs]`, tabs `[data-testid=document-tab]`, `+` is `[data-testid=document-new]`), `Duplicate`, `Insert`, `Attach…`, and the frame `iframe[title=CyberChef]`. `Loading CyberChef…` covers it until the adapter is ready; CyberChef's own spinner can stay about a second longer inside the frame.

## Driving it with Chrome CDP

The driver's selectors and `waitText` read the app's document, never the frame's. Prove what lands in CyberChef from a screenshot (`-after.png`), taken by a later drive once its spinner is gone.

Proven sequences:

```json
{"name":"goto-chef-menu","steps":[{"key":"cmd+k"},{"waitSelector":"dialog[open]"},{"key":"alt+g"},
 {"click":"dialog[open] button","hasText":"CyberChef"},{"waitPath":"/cyberchef"},{"waitText":"Recipe 1"},
 {"waitNoText":"Loading CyberChef","timeoutMs":30000}]}
```

⌘K with focus inside the frame (run from `/cyberchef`):

```json
{"name":"chef-menu-new","steps":[{"click":"iframe[title=CyberChef]"},{"key":"cmd+k"},{"waitSelector":"dialog[open]"},
 {"click":"dialog[open] button","hasText":"New Recipe"},{"waitText":"Recipe 2"}]}
```

`{"key":"cmd+n"},{"waitText":"Recipe 3"}` proves the shortcut path. Send to CyberChef, from Checkpoint's Rules (its Lua editor is an editor like any other):

```json
{"name":"send-to-chef","steps":[{"text":"Rules"},{"waitText":"interceptRequest"},{"click":"div[data-language=lua]"},
 {"key":"cmd+alt+c"},{"waitPath":"/cyberchef"},{"waitNoText":"Loading CyberChef","timeoutMs":30000}]}
```

then `drive.sh cyberchef steps '{"name":"after-send","steps":[{"waitText":"Recipe 1"}]}'` and check its screenshot: the rules are the input. Insert, with one proxied pair (see ledger.md for capturing one):

```json
{"name":"chef-insert","steps":[{"waitText":"Recipe 1"},{"key":"cmd+i"},{"waitSelector":"[data-testid=insert-panel]"},
 {"click":"[data-testid=insert-row]","hasText":"<path>"},{"waitSelector":"[data-testid=cyberchef-source-bar]"},
 {"click":"[data-testid=cyberchef-source-res]"},{"waitSelector":"[data-testid=cyberchef-source-res][aria-pressed=true]"},
 {"click":"[data-testid=cyberchef-source-body]"},{"waitSelector":"[data-testid=cyberchef-source-body][aria-pressed=true]"}]}
```

The row click puts the request in the empty input tab and shows the From bar (`From #N METHOD path`); Res swaps in the response and Body its body, each rebaking (check the step screenshots). A second insert opens a new input tab. Res is disabled while the pair has no response. Swapping an input edited since it went in asks `Replace your edits?` first; the driver can't type inside the frame, so `send.test.js` covers that rule.

## Gotchas

- Recipes persist per project in Marasi's document store (blank tabs stay unsaved until edited, renamed, or attached; older services returning 404 fall back to in-memory mode). Pending saves flush automatically before switching projects or quitting, and only genuinely unsaved/failed/conflicted/detached recipes (or non-empty ones in 404 fallback mode) prompt (project-open.md).
- CyberChef's Save and Load recipe buttons (and Ctrl+Alt+L) open Rename and Switch; its local storage never holds recipes. Its own shortcuts are Ctrl+Alt+letter on every platform: Ctrl+Alt+Space bakes, and Ctrl+Alt+B toggles a breakpoint (v11.6.0).
- `{"key":"ctrl+alt+space"}` reaches the frame when it has focus, but the result is only visible in a screenshot; check-tools.sh proves the bake.
- Attach… needs a finding or test case to attach to (logbook.md); the Artifact is one text file with the input, the operations and the output.
- Settings → About's Licences list credits CyberChef (Apache-2.0, Crown Copyright, its LICENSE and notice); check-tools.sh proves the texts ship.
