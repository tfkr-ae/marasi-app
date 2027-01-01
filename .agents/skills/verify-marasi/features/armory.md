# Request fuzzing

## Sub-features

- The dock: request templates and their runs as a tree, with run status badges
- The template header (name, description, Save, Delete) and the request editor with `@@x@@` payload positions
- Run settings: attack type, concurrency, HTTPS, wordlists, and the pinned Launch / Save as draft footer
- Pause and resume a run in progress: a `Pause run` / `Resume run` button on the run's row and `⌘⇧P` (`armory.page.pause-run`, `Pause or Resume Armory Run`); a paused run shows a `paused` badge
- Persisted runs, statuses kept current by the service's `armory.run.*` events, and the run's traffic table: read a page at a time, sorted by #, Time, Status or Length
- Group by None, Status or Length: a section per value, counted by Marasi, with fold, Expand all and Collapse all
- The traffic Selection: ⌘-click, ⇧-click, the selected count and Clear
- Whole groups and the run: ⌘-click or right-click a group header, ⌘A (`Select All Traffic`)
- The request drawer, its details column, and the traffic row menu (Launchpad, Finding, Test case), on one pair or the Selection
- Request detail handoff from Ledger
- gRPC runs: the template's framing chip, the `gRPC status` column, filter and grouping, and the run's failed attempts

## How to get to it (user POV)

Select the rail item titled `Armory` or press `Command+6`. The page is a dock and a workspace:

- **Dock.** The header reads `Templates n`, with `Refresh runs`, `Expand all`, `Collapse all` and `Create template` (the primary `+`, title `New template`). Collapsed, the strip reads `Templates` (`Show templates` restores it). Below sit `Search templates` and the tree (`[role=tree]`): a template is a `treeitem` (`title` is its description or name) with an `Expand`/`Collapse` chevron (`aria-expanded`); its runs are `treeitem`s under a `[role=group]` (`title="<n> workers · <date>"`), showing the attack type and a status badge (`complete`, `in progress`, `paused`, `draft`; `.badge`). The selected one carries `aria-current=true`. Hovering a run, or selecting it, shows `Start run` (drafts), `Pause run` and `Cancel run` (in progress), `Resume run` and `Cancel run` (paused) or `Delete run` (any run that isn't in progress or paused, drafts included). `⌘⇧P` (`armory.page.pause-run`) pauses the selected run in progress or resumes it when paused; toasts `Run paused` and `Run resumed`. A fresh scratchpad reads `No templates yet` in the tree and `No template selected` in the workspace; a search with no match reads `No matching templates`.
- **Workspace.** A header with `Template name`, `Save` and `Delete template` (icon), and `Description` below. Then the request editor (`.armory-editor`), under a `Request` bar with its own Prettify (`[data-testid=pane-prettify-request]`, `⌘⇧J`) and Wrap lines (`⌘⇧W`), and `Run settings` side by side, stacked below 1024 px. The `Run settings` button (title `Hide run settings` / `Show run settings`, `⌘P`) folds them. The fields are `Attack type` (a select), `Concurrency`, `Use HTTPS` (`div[role=switch]:has(input[name="Armory HTTPS"])`) and `Wordlists n` with `Add wordlist` and a chip per list (`Remove <file>`). A footer pinned under them holds the validation message, `Launch` and `Save as draft`.
- **Traffic.** At the bottom, `Traffic n items` (title `Hide traffic` / `Show traffic`) folds the table; `n` counts the rows read so far, with `+` while more pages are unread. The table (`[role=grid]`) is one scrolled list that reads the next 200 rows (`QueryArmoryRunTraffic`) as it nears the end. It has the Ledger's columns `# · Time · Method · Host / Path · Status · Length` as 22 px rows (`button[role=row]`, `data-pair-id`). The `#`, `Time`, `Status` and `Length` headers are buttons (`[role=columnheader]`, title `Sort by <label>`, `aria-sort`): one click sorts ascending, the next descending, the third back to # order; the sorted header is primary-coloured with an up or down arrow. Pending pairs sort last both ways. While sorted other than `#`/`Time` ascending, pairs a live run sends don't move the rows: the bar shows `n new · Show` (title `Show them, from the top`), which reads the rows again. In # order they join the end. The run, sort, scroll position and open pair survive page visits; the sort also carries to the next run. The host and path share one cell (`.tr-url`: `.tr-host`, `.tr-path`); when the column is narrow the host truncates first, so the path stays readable. Without a run it reads `Select a run to view traffic`; with a run but no rows yet, `No requests captured yet`.
- **Group by.** After `Traffic n items` the bar reads `Group by` and three square chips (`[role=radiogroup][aria-label="Group by"] [role=radio]`, `aria-checked`): `None` (the default when a run first opens), `Status` and `Length`; the active chip takes the theme's primary variant. Grouped, `n` is the run's exact count (`CountArmoryRunTraffic`, no `+`), and two icon buttons follow the chips, `Expand all` and `Collapse all`. The table becomes a header per value (`[role=grid] button[aria-expanded]`): a chevron, the value (`403`, an exact length such as `1,245 B`, or `…` for pairs with no response), a count chip (amber `variant-soft-warning` with title `Outlier: the only pair with this value` for one pair), and the share right-aligned with one decimal (`69.0%`). The header is tinted primary up to its share, with a sliver for the smallest. Groups are rarest first, ties by value; a group over 40 % of the run starts folded and shows no rows. Clicking a header folds or expands it (its title is `Click to fold, ⌘-click to select the group, right-click to act on it`, or `expand`); an expanded group reads its own rows, 200 at a time, with a `Load more` row where its unread pages start. Grouped by status, the Status header is plain text, not a sort button, and a Length sort orders rows within each status group. Grouped by length, a Length sort orders the groups by length (pending last) and their rows stay in # order. Grouping by the sorted column's field puts the sort back to #. Folds reset when the grouping changes; grouping and sort carry to the next run. In a live run, counts and shares follow arrivals, groups the run adds join the end, and new pairs wait behind `n new · Show`, which counts and orders the groups again.
- **Selection.** As in the Ledger: ⌘-click a row toggles it, ⇧-click selects the rows shown from the anchor (the last row clicked without ⇧, including one a plain click opened) to it, in the current sort, and ⌘⇧-click adds that range. Selected rows take the full-row tint `bg-primary-500/25` (`aria-selected=true`). While a Selection exists the bar's right end reads `n selected · right-click for actions` and a `Clear` button. A plain click opens the pair and empties the Selection; ⌘-click and ⇧-click leave the drawer as it was. The open pair carries `aria-current=true` and the Ledger's focus frame (`.tr-focus`, a primary border), not a tint. The Selection survives a sort and empties when another run opens.
- **Whole groups and the run.** ⌘-click a group header to select every pair in the group, folded or not read, and again to drop it; ⌘-clicking more headers adds them. ⌘A (`armory.page.select-all-traffic`, `Select All Traffic` in ⌘K, found by any of its words in any order, such as `select all traffic`) selects every pair in the run, but selects text while focus is in the template editor or a field. Both are a query Selection under the as_of the groups were counted at (`CountArmoryRunTraffic` reports it), so `n selected` is the exact count and later arrivals stay out. A header whose pairs are all selected reads `all selected` in primary at its right with a 2 px primary left edge (`shadow-primary-500`); some of them, `some selected`. ⌘-clicking a row while a group or the run is selected goes on from the rows read (as the Ledger's ⌘A does). Right-clicking a header opens the row menu for that group and leaves the Selection alone. For a query target with pairs not read (a folded group, ⌘A) the menu header reads `All 42 matching` and `f-new`/`t-new` are disabled; a group whose pairs are all read lists them (`8 requests`) and `New test case with 8 requests` attaches every one.
- **Drawer.** Clicking a row opens `.armory-drawer-box` over the bottom of the workspace, right of the dock, never over the rail. Until it is dragged, its top edge meets the top of the traffic section (the box's top equals the `Traffic n items` section's top, border included), so the editor and `Run settings` don't move; with the traffic section folded it opens at 38 % of the workspace. Dragging its top edge (`.armory-drawer-resize`, title `Drag to resize the drawer`) sets its share of the workspace from 15 % to 85 %, read back from the box's inline `height`; the share survives closing and page visits, opening another project puts it back to the default, and the handle is hidden while maximised. It holds the request (`.armory-drawer-request`) and the response (`.armory-drawer-response`) side by side; when the panes are under 480 px wide (`.armory-drawer-panes[data-stacked=true]`) the request sits over the response. On its left is the icon rail (`.armory-drawer-rail`) or, after `Show the details`, the 240 px details column (`.armory-drawer-column`, `Collapse the details`): `#N`, the facts (`.armory-drawer-facts`), `LINKED` findings and test cases (hover a link for its unlink ×), and `Actions`: `Copy request`, `Copy response`, `Copy URL` and `More actions`. Both carry `Previous request`, `Next request` (they step in the table's order; grouped, through the open pair's group only, and each is `disabled` at that group's or the run's end; Next reads the next page when it needs to), `Maximise the drawer`/`Restore the workspace`, and `Close the drawer`. Esc closes it wherever focus is, unless a modal, the Marasi menu or the row menu is open: those close first, one Esc each. The response pane bar's Response | Note tabs (`.armory-drawer-response [data-pane=note]`) show the pair's note in the response's place (`.armory-drawer-note`), saved a moment after typing stops (`.pair-note[data-status=saved]`).
- **gRPC.** A template that names a message framing shows it as a grey mono chip after its name in the tree (`[data-testid=armory-template-framing]`, title `Message framing: grpc`). For a run whose template framing is `grpc` or `grpc-web`, or with any pair carrying a grpc-status, the table gains a `gRPC status` column after Status (`3 INVALID_ARGUMENT`; OK green, any other red) and the bar a `gRPC status` select (`select[aria-label="gRPC status"]`: `Any`, `OK`, `Not OK`, then each code), which narrows the rows, groups, counts and ⌘A to `grpc_status` (`= 0`, `!= 0`, `= n`; `Not OK` skips pairs with none). Each run opens on `Any`. A live run's rows get their status from each call's `traffic.response` event (its `grpc_status`, Marasi 48b9fec or later), with no read. The bar's `Group by` also offers `gRPC status` for such a run (and keeps it while a run is grouped that way): a section per grpc-status, labelled like the column (`0 OK`, `3 INVALID_ARGUMENT`), with `…` for pairs that have none, narrowing by `grpc_status = n` and `NOT grpc_status >= 0`. While the run has failed attempts (requests it built but didn't send, since a message didn't encode), the bar's right end shows `n failed` (`aria-pressed`); pressed, it lists them in the table's place: `Time · Payloads · Error`, each payload as `position: "value"` and the error naming the message, line and column.
- **Row menu.** Right-clicking a selected row targets the whole Selection (the header reads `3 requests`, `lp-new` reads `New launchpad with 3 entries`, the launchpad is named `3 requests` with description `Launchpad for Requests 4, 5, 6`); right-clicking an unselected row targets that row alone and keeps the Selection. Right-clicking a row, or the drawer's `Actions` / `More actions` (always the open pair), opens the Ledger's `.ledger-row-menu` pared down to `Send to Launchpad` (`lp-new`, `lp-add`), `Copy URL` (`copy-url`, `Copy N URLs` for several; added 2026-12-08), `Finding` and `Test case` (`f-new`/`t-new`, `f-link`/`t-link`, `f-unlink`/`t-unlink`), plus the installed rigs' actions under `Rigs`. Its footer has no `⇧-click to extend` hint. Toasts: `Sent to a new launchpad` (named `Request <n>`), `Finding created`, `Test case created`, `Linked to test case "<title>"`, `Unlinked from test case "<title>"`.
- **Editor menu.** A right-click in the drawer's request or response editor opens the editor menu (`dialog.editor-selection-dialog`, see [ledger/drawer.md](ledger/drawer.md)): the selection's `Copy` and `Send to CyberChef`, the clicked header's `Hide <header>`, then the open pair's Armory row menu (`Send to Launchpad`, `Copy URL`, `Finding`, `Test case`), headed `Request N`. Proven 2026-12-09.

Shortcuts: every menu shortcut for this feature is a catalog action in context `armory.page` (drawer closed) and `armory.drawer` (drawer open: `⌘]`/`⌘[` step the requests) in `frontend/src/lib/keybindings/catalog.js`; the Marasi menu (`⌘K`) on the page lists them with their current keys.

## Driving it with Chrome CDP

Run `scripts/drive.sh armory` for route proof (`/armory` plus `Templates`).

**What a run sends.** An edit of the template keeps every line ending it doesn't touch: create one through the API with mixed endings (`POST /armory/template`, `raw_template`), edit and `Save`, and compare each run's bytes at a raw-socket origin. Prettify and typing in the body keep a template's `Content-Length` right when it was, counting each `@@…@@` as its fallback, and else, or with a marker in the field, leave it alone. Marasi sets it for each HTTP/1.1 request it sends, and for HTTP/2's when the template's is right for its fallbacks; any other goes out as typed, and a server refuses it. A template with `{{if}}`, `{{range}}` or the like has no Prettify button. Proven 2026-12-22.

**Seeding a run.** Start `python3 scripts/bench-server.py` (127.0.0.1:18999), upload a wordlist of paths (one per line) to the service: `curl -H "Authorization: Bearer $(cat "$MARASI_VERIFY_STATE_DIR/service-password")" -X POST --data-binary @paths.txt "$(cat "$MARASI_VERIFY_STATE_DIR/control-url")/wordlist?name=common-paths.txt"`, and drive (proven with 8 paths, waiting for `8 items`; under concurrency 10 the proxy answers a few `502`):

```json
{"name":"seed-run","steps":[
 {"click":"[aria-label=\"Create template\"]"},{"waitSelector":".modal-example-form input"},
 {"click":".modal-example-form input"},{"insert":"api-path-discovery"},{"text":"Create","within":".modal-example-form"},
 {"waitText":"Template created"},{"waitNoSelector":".modal-example-form"},
 {"click":".armory-editor .cm-content"},{"key":"cmd+a"},{"insert":"GET /@@x@@?size=256 HTTP/1.1\nHost: 127.0.0.1:18999\nAccept: */*\n\n"},
 {"text":"Save"},{"waitText":"Template saved"},
 {"click":"div[role=switch]:has(input[name=\"Armory HTTPS\"])"},
 {"waitSelector":"div[role=switch][aria-checked=false]:has(input[name=\"Armory HTTPS\"])"},
 {"text":"Add wordlist"},{"waitSelector":"[aria-label=\"Refresh wordlists\"]"},{"click":"[aria-label=\"Refresh wordlists\"]"},
 {"text":"common-paths.txt"},{"waitSelector":"[aria-label=\"Remove common-paths.txt\"]"},
 {"waitEnabledText":"Launch"},{"text":"Launch"},{"waitText":"Run started"},
 {"waitText":"complete","within":"[role=tree] .badge","timeoutMs":20000},
 {"waitText":"8 items","timeoutMs":20000}]}
```

Then query `select status, max_concurrent from armory_run`, and check that `request` rows carry `json_extract(metadata,'$.armory_run_id')`.

**Prettify a template.** It is an edit, off until pressed, and what is saved and run. `aria-pressed` tells its state; off or `⌘Z` (with the editor focused) gives back the exact text, and after an edit JSON goes back on one line with its markers whole. A form, NDJSON or framed template has only Wrap lines, and so has one with `{{if}}` or `{{range}}`, one whose body could mean something by its whitespace, and one laid out already. With the drawer open, `⌘⇧J` reaches the template only while it has the focus; the drawer's buttons share the test ids, so scope to `[data-pane-side=template]`. To prove what is sent, run it against a raw-socket origin that keeps each request's bytes and compare the bodies with the saved `raw_template` (`GET /armory/template/{id}`; the list leaves it out). Proven 2026-12-22 with 24 harpoon requests: a payload with a space in the request target isn't sent, prettified or not.

**Out of scope.** `Launch` on a new run and `Start run` on a draft ask first (`[data-testid=modal]`, `Start out of scope?`, `Start anyway`) when Marasi says that some of the run's URLs are out of scope: `2 of 5 URLs are out of scope, such as …`. Seed it with `POST /scope/rules` `{"action":"exclude","host":"127\\.0\\.0\\.1","path":"/admin.*"}`, a wordlist with `admin` and `admin/keys` in it and `GET /@@x@@`. `Cancel` creates no run and sends nothing, so count the origin's requests. Delete the wordlist (`DELETE /wordlist/<name>`) and a draft asks `Start without a full scope check?`. With scope off (`POST /scope/enabled` `{"enabled":false}`) nothing asks. Needs a CLI from Marasi 9d4fa53 or later; an older one never asks. Proven 2026-12-30.

**Pause and resume.** A run row in `in progress` has `Pause run` (`[aria-label="Pause run"]`, `Cancel run` beside it); `paused` has `Resume run` (`[aria-label="Resume run"]`) in its place. The toasts read `Run paused` and `Run resumed`; a command the run has moved past reads `Run is no longer in progress`, `Run is not paused`, `Run has already finished` or, for delete, `Cancel the run before deleting it`. The service stops handing out queued requests while paused (`marasi armory run get` shows `paused`, `GET /armory` rows `status` `paused`); a paused run still counts as active for the template badge and the rail badge, and blocks a project switch. Seed with an origin that sleeps (a `ThreadingHTTPServer` answering after 0.5 s on `127.0.0.1:18835`), a wordlist `slow-paths.txt` of 30 lines uploaded as in `seed-run`, and `Concurrency` 1 (click the field, ⌘A, insert `1`) so the run lasts long enough to pause. Proven:

```json
{"name":"pause-run","steps":[
 {"click":"[aria-label=\"Create template\"]"},{"waitSelector":".modal-example-form input"},
 {"click":".modal-example-form input"},{"insert":"pause-two"},{"text":"Create","within":".modal-example-form"},
 {"waitText":"Template created"},{"waitNoSelector":".modal-example-form"},
 {"click":".armory-editor .cm-content"},{"key":"cmd+a"},{"insert":"GET /@@x@@ HTTP/1.1\nHost: 127.0.0.1:18835\nAccept: */*\n\n"},
 {"text":"Save"},{"waitText":"Template saved"},
 {"click":"div[role=switch]:has(input[name=\"Armory HTTPS\"])"},
 {"waitSelector":"div[role=switch][aria-checked=false]:has(input[name=\"Armory HTTPS\"])"},
 {"text":"Add wordlist"},{"waitSelector":"[aria-label=\"Refresh wordlists\"]"},{"click":"[aria-label=\"Refresh wordlists\"]"},
 {"text":"slow-paths.txt"},{"waitSelector":"[aria-label=\"Remove slow-paths.txt\"]"},
 {"click":"input[type=number]"},{"key":"cmd+a"},{"insert":"1"},
 {"waitEnabledText":"Launch"},{"text":"Launch"},{"waitText":"Run started"},
 {"waitSelector":"[aria-label=\"Pause run\"]"},{"click":"[aria-label=\"Pause run\"]"},{"waitText":"Run paused"},{"waitSelector":"[aria-label=\"Resume run\"]"}]}
{"name":"resume-run","steps":[{"click":"[aria-label=\"Resume run\"]"},{"waitText":"Run resumed"},{"waitText":"in progress","within":"[role=tree]"},{"waitText":"30 items","timeoutMs":40000}]}
```

`select status from armory_run` reads `paused` after the first and, once the second ends, `complete` for the new run (other, older runs also read `complete`, so wait on `30 items` rather than a `complete` badge). Reset between drives (`scripts/reset.sh`), since each drive refuses to start over an overlay.

**Sorting by Length.** Seed a run whose responses differ in length: the seed recipe with template `GET /probe?size=@@x@@ HTTP/1.1` and a wordlist of 250 shuffled numbers (`seq 1 250 | sort -R`). Watched live in # order, the run's pairs join the end, so it reads `250 items`. A sort reads from the top, 200 rows at a time:

```json
{"name":"sort-length","steps":[
 {"click":"[role=grid] [role=columnheader]","hasText":"Length"},
 {"waitSelector":"[role=columnheader][aria-sort=ascending]"},{"waitText":"200+ items"},
 {"click":"[role=grid] [role=columnheader]","hasText":"Length"},
 {"waitSelector":"[role=columnheader][aria-sort=descending]"},{"waitText":"/probe?size=250"},
 {"wheel":"[role=grid]","deltaY":20000},{"waitText":"250 items"},
 {"click":"[role=grid] [role=columnheader]","hasText":"Length"},
 {"waitNoSelector":"[role=columnheader][aria-sort=descending]"}]}
```

`Next request` in the drawer then steps in the sorted order. `hasText` matches substrings, so `/probe?size=2` also matches `size=25…`; pick a row by its number and time (`"207 09:28:30"`) read from the `-after.json` text. To see arrivals wait, sort by Length and `Launch` again: the new run's first pairs read straight into the empty table, later ones wait behind `n new · Show`, and the rows plus `n` add up to the run. The proxy's own `502 Bad Gateway` pairs store length 0, so they sort as the shortest, and the Length cell is blank.

**Grouping a run with mixed statuses and lengths.** `bench-server.py` only answers 200, so run a scratch server outside the repo that answers `GET /s/<status>/<size>` with that status and a `<size>`-byte body (on 127.0.0.1:18998), seed a wordlist such as 30× `404/1245`, 6× `403/1245`, 2× `403/990`, 2× `200/512`, `404/1251` and `500/88` (`sort -R`), and use the seed recipe with template `GET /s/@@x@@ HTTP/1.1` and `Host: 127.0.0.1:18998`. Under concurrency 10 the proxy answers a few probes `502` with length 0, so the counts vary run to run; read them from `-after.json`. Then:

```json
{"name":"group","steps":[
 {"click":"[role=radiogroup] [role=radio]","hasText":"Status"},{"waitSelector":"[role=radio][aria-checked=true]","hasText":"Status"},
 {"click":"[role=grid] button[aria-expanded=false]","hasText":"404"},{"waitSelector":"[role=grid] button[role=row]","hasText":"/s/404/1245"},
 {"click":"[title=\"Collapse all\"]:not(.dock-icon)"},{"waitNoSelector":"[role=grid] button[role=row]"},
 {"click":"[title=\"Expand all\"]:not(.dock-icon)"},{"waitSelector":"[role=grid] button[role=row]","hasText":"/s/404/1245"},
 {"click":"[role=radiogroup] [role=radio]","hasText":"Length"},{"waitText":"1,245 B"},
 {"click":"[role=grid] [role=columnheader]","hasText":"Length"},{"waitSelector":"[role=columnheader][aria-sort=ascending]"}]}
```

Prefix `{"key":"cmd+alt+shift+t"},{"waitSelector":"html.dark"}` for the dark theme.

Stepping within a group: grouped by status with everything expanded, open a group's first row (pick it with `nth`, counted from the `-after.json` text), `Show the details`, then `Next request` or `⌘]` until the column reads the group's last `#N`. There `.armory-drawer-column [aria-label="Next request"][disabled]` matches and another `⌘]` leaves `#N`; a `⌘[` then steps back inside the group. At the group's first row `Previous request` is disabled.

**Drawer and row menu** (rows are `button[role=row]`; scope them by path). This assumes `/admin` is linked to the test case "API path probe" (`t-new` on a row, then `More actions` › `Test case` › `Link to test case` in the drawer):

```json
{"name":"drawer","steps":[
 {"click":"[role=grid] button[role=row]","hasText":"/admin?size=256"},
 {"waitSelector":".armory-drawer-box"},{"waitText":"HTTP/1.0 200","within":".armory-drawer-response"},
 {"key":"escape"},{"waitNoSelector":".armory-drawer-box"},
 {"click":"[role=grid] button[role=row]","hasText":"/admin?size=256","button":"right"},
 {"waitSelector":".ledger-row-menu"},{"hover":".ledger-row-menu [data-menu-item=testcase]"},
 {"waitSelector":".ledger-row-submenu [data-menu-item=t-link]"},{"hover":"[data-menu-item=t-link]"},
 {"waitSelector":".ledger-row-submenu[data-menu-level=\"2\"] [role=menuitemcheckbox][aria-checked=true][aria-disabled=true]"},
 {"key":"escape"},{"key":"escape"},{"key":"escape"},{"waitNoSelector":".ledger-row-menu"}]}
```

**Selection to a new launchpad.** On the seeded run (8 paths; read the row order from `-after.json`, here `/orders`, `/status`, `/items` were adjacent):

```json
{"name":"selection","steps":[
 {"click":"[role=grid] button[role=row]","hasText":"/orders?size"},
 {"waitSelector":".armory-drawer-box"},{"key":"escape"},{"waitNoSelector":".armory-drawer-box"},
 {"click":"[role=grid] button[role=row]","hasText":"/items?size","modifiers":["shift"]},
 {"waitText":"3 selected · right-click for actions"},
 {"click":"[role=grid] button[role=row]","hasText":"/status?size","button":"right"},
 {"waitSelector":".ledger-row-menu"},{"hover":".ledger-row-menu [data-menu-item=launchpad]"},
 {"waitText":"New launchpad with 3 entries","within":"[data-menu-item=lp-new]"},
 {"click":"[data-menu-item=lp-new]"},{"waitText":"Sent to a new launchpad"}]}
```

Then `select r.path from launchpad_request lr join request r on r.id = lr.request_id` lists the three paths.

**Whole groups and ⌘A.** On the mixed run grouped by Status (42 pairs; 404 folded). Click a non-input control, such as the `Method` column header, before ⌘A, so focus isn't in the editor:

```json
{"name":"group-testcase","steps":[
 {"click":"[role=grid] button[aria-expanded]","hasText":"403","button":"right"},
 {"waitSelector":".ledger-row-menu"},{"waitText":"8 requests","within":".ledger-row-menu"},
 {"hover":".ledger-row-menu [data-menu-item=testcase]"},
 {"waitText":"New test case with 8 requests","within":"[data-menu-item=t-new]"},
 {"click":"[data-menu-item=t-new]"},
 {"waitSelector":"input[placeholder=\"Test case title\"]"},{"click":"input[placeholder=\"Test case title\"]"},{"insert":"403 group probe"},
 {"waitText":"#41"},{"waitEnabledText":"Save and close"},{"text":"Save and close"},
 {"waitNoSelector":"input[placeholder=\"Test case title\"]"}]}
```

```json
{"name":"select-all-launchpad","steps":[
 {"click":"[role=grid] [role=columnheader]","hasText":"Method"},{"key":"cmd+a"},
 {"waitText":"42 selected · right-click for actions"},
 {"waitText":"all selected","within":"[role=grid] button[aria-expanded=false]"},
 {"click":"[role=grid] button[role=row]","hasText":"/s/403/990","nth":1,"button":"right"},
 {"waitSelector":".ledger-row-menu"},{"waitText":"All 42 matching","within":".ledger-row-menu"},
 {"hover":".ledger-row-menu [data-menu-item=launchpad]"},
 {"waitText":"New launchpad with 42 entries","within":"[data-menu-item=lp-new]"},
 {"click":"[data-menu-item=lp-new]"},{"waitText":"Sent to a new launchpad"}]}
```

Then `select t.title, count(*) from test_cases t join test_case_requests tr on tr.test_case_id = t.id group by t.id` reads `403 group probe|8`, and `select l.name, count(*) from launchpad l join launchpad_request lr on lr.launchpad_id = l.id group by l.id` reads `42 requests|42`. The test case modal's title box is `input[placeholder="Test case title"]`; the `Requests` tab count is not one text run, so wait for a pair number (`#41`) instead. After `Save and close`, wait for the modal to close: a wait for `Saved test case` timed out there. The drawer opens over the traffic section and hides the rows; to see the open pair's frame with rows beside it, shrink the drawer first: `{"drag":".armory-drawer-resize","to":".armory-drawer-box","toEdge":"bottom"}`.

Esc closes the drawer even with focus in the template editor or a field. The details column stays expanded once opened (`Show the details`), so wait for `.armory-drawer-column` or `.armory-drawer-rail` rather than clicking the toggle blind. A linked target is labelled `Already linked`; to link one, click it by text in the level-2 submenu (`{"click":".ledger-row-submenu[data-menu-level=\"2\"] button","hasText":"API path probe"}`). The finding and test case modals are the Logbook's record modal (`[data-record-modal=finding]` or `[data-record-modal=testCase]`): nothing is written until `Save and close` (`Finding created`, `Test case created`), and `[aria-label=Close]` closes a clean modal or asks on a dirty one (`Keep editing`, `Discard`, `Save and close`), so closing does not save. The title box is `input[placeholder="Finding title"]` or `input[placeholder="Test case title"]`.

**gRPC runs.** Run grpc-go's interop server (`GOWORK=off go run google.golang.org/grpc/interop/server@v1.85.0 -port 50051`) and send one `UnaryCall` through the proxy whose `SimpleRequest` asks for a status (field 7 `EchoStatus { code, message }`): `printf '\x00\x00\x00\x00\x0a\x10\x04\x3a\x06\x08\x00\x12\x02\x68\x69' > req.bin`, then `curl --noproxy '' --proxy http://127.0.0.1:<proxy port> -p --http2-prior-knowledge -X POST -H 'content-type: application/grpc' -H 'te: trailers' --data-binary @req.bin http://127.0.0.1:50051/grpc.testing.TestService/UnaryCall`. Send it to Armory from the Ledger (the oldest `UnaryCall` row, by its time), replace `1:VARINT 0` with `1:VARINT @@0@@` in the editor, turn HTTPS off and launch with a wordlist such as `0 3 5 abc 7 13 16`: the table reads `6 items` with `0 OK` … `16 UNAUTHENTICATED`, and `1 failed` lists `0: "abc"` with `message 1: line 12 column 12: bad number "abc"`. On the select, `{"click":"select[aria-label=\"gRPC status\"]"},{"key":"n"},{"key":"enter"}` picks `Not OK` (`5 items`).

**Narrow widths.** The driver keeps the page at 1600x900. To check reflow, resize the headless window with `Browser.setWindowBounds` after `Page.bringToFront` on the Wails page (otherwise the window can resize while the page keeps 1600 px, as when a stray `chrome://settings/help` tab is in front), then restore 1600x900 before the next drive.

## Gotchas

- A run that finishes while its pause or resume is answering: the `armory.run.*` event that ends it can land before the command's reply, which still calls it active, and the store drops that reply. Before the fix, the dock stayed `in progress`, Home counted it and the rail badge stayed until `Refresh runs`. Proven: an origin on `127.0.0.1:18836` that sleeps 3 s while a flag file exists and answers at once without it; a 12-line wordlist at the default concurrency 10; Pause right after `Run started` (10 in flight, 2 queued); wait 5 s for those to drain; remove the flag; then `{"click":"[aria-label=\"Resume run\"]"},{"waitText":"Run resumed"},{"waitText":"12 items","timeoutMs":20000},{"waitText":"complete","within":"[role=tree] .badge","timeoutMs":8000},{"waitNoSelector":"[data-testid=armory-badge]"}`. Home then reads `Armory runs` `0`.

- From the Ledger: open a pair's drawer and press `⌘⇧A` (toast `Request N sent to Armory`). The app calls `POST /armory/template/from-pair/{id}`, so the template is the one `marasi armory template create --from-pair` builds (needs Marasi 0db2351 or later): named `<METHOD> <host> <path>`, no description, `\` and `@` escaped so it renders back to the capture, and a gRPC, gRPC-Web or Connect call as a message-form body with its framing (`--- message ---` then the protoscope text form). Compare the two with `template get --json`. An ordinary request is stored as it went to the origin, an origin-form line (`GET /ledger-first HTTP/1.1`) with a `Host` header and curl's other headers, and `Use HTTPS` starts on. Put a payload position in the request line, turn HTTPS off for an `http` origin, then Launch. The run's badge sits under the template, so expand it with `[role=tree] button[aria-label=Expand]` before waiting for `complete`.
- **The active set.** The store reads every template's active runs, in progress or paused, with one `GET /armory/run?status=in_progress,paused` on load, resync and before cancelling, then follows `armory.run.*`. The rail's Armory icon carries a badge with the count (`[data-testid=armory-badge]`, `aria-label` and title `Armory · n running`, `1 running · 1 paused` or `n paused`), and each template row in the tree a primary chip with its own count (`[data-testid=armory-template-running]`, title likewise), collapsed or not. Home's `Armory runs` figure counts them too and reads `n paused` under the number while any is paused. Proven: two runs from two templates started over the CLI show `2` on the rail and `1` on each row; stopping the control listener from outside (`service control stop`) drops and reconnects the app, and the resync reads the set again with that one request; `GET /armory/template/{id}/run` goes out only for a template whose run list the dock has open.
- **Delete a run.** `Delete run` counts first, then asks (`Delete this run and its 300 requests? 2 of them are evidence in a finding. This can't be undone.`; `Delete this run? …` for a draft), and `Delete` removes the requests from the Ledger, sitemap and launchpads before the run. On a phone width, wait for a toast such as `Run cancellation requested` to go before tapping `Delete`: it covers the dialog's buttons. Proven 2026-12-30.
- **Delete a template.** `Delete template` counts every run it has, listed or not, then asks the same way by name (`Delete "Login" and its 120 requests? 2 of them are evidence in a finding. This can't be undone.`; `Delete "Login"? …` when its runs sent nothing). With a run in progress or paused there is no dialog, only the toast `Cancel the template's runs before deleting it`. To see one fail partway, patch the page's `fetch` to answer the second `/traffic/bulk/delete` with a 500: the template stays, the shown run's rows and drawer go, and deleting it again asks about what is left. Proven 2026-12-30, on desktop and at phone width.
- **A delete that no longer matches its confirmation.** With the dialog open, start a draft run or add a run to the template through the control API, then press `Delete`: nothing goes and the toast reads `The run changed. Delete it again` or `The template's runs changed. Delete it again`. To see a late refusal, hold the first `/traffic/bulk/delete` answer, or the `DELETE /armory/template/{id}` request, with CDP `Fetch`, start one of the template's drafts against a slow target, then let it go: the toast reads `Deleted 20 requests, but not the template. Cancel the template's runs before deleting it`, and the template and the active run stay. Failing one run's `finding:*` count the same way makes the dialog say `At least 2 of them are evidence in a finding; couldn't check them all.` Proven 2026-12-30.
- **Pause and resume.** Proven against marasi eeb142a with a slow target (a scratch server outside the repo sleeping 1 s per request on 127.0.0.1:18997, a 2 000-line wordlist, concurrency 10): `Pause run` turns the badge `paused` and shows `Resume run` and `Cancel run` with no `Delete run`; `GET /armory/run?status=paused` holds the run and its `progress.entries` stays put after the drain; `⌘⇧P` resumes it (`in progress`, entries rising again) and pauses it again; `Cancel run` on the paused run reads `cancelled`, drops the rail badge and brings back `Delete run`. A pause over the control API (`POST /armory/run/{id}/pause`) reaches the page through `armory.run.updated` (`Resume run`, badge `1 paused`, Home `1 paused`), and `DELETE /armory/run/{id}` on it answers `409`.
- Active runs reach Go's switch and quit guard through `SetActiveArmoryRunCount`. Proven: with a run started over the API (`POST /armory/run`, then `/start`, concurrency 1, a 20 000-line wordlist), `⌘⌥O` › `second` › Enter is declined (the server build answers the dialog's Cancel) and `second.marasi` isn't created; once the run stops, the same switch opens `second`.

- Wordlists live on the service (`POST /wordlist`), not in the `.marasi` file. A list uploaded after startup appears through the `wordlist.added` event, or `Refresh wordlists` in the Add wordlist modal.
- A new template's request is empty. Validation then requires at least one `@@x@@` payload position, a `Host` header, and concurrency from 1 to 100.
- Validation is debounced by 300 ms and starts out pending, so `Launch` is disabled until it finishes. Wait with `waitEnabledText`.
- Harpoon and broadside require exactly one wordlist; tandem and maelstrom require one per payload position.
- Run status comes from the service's `armory.run.*` events (no poll), so a run another client starts shows `in progress` too. Wait for `[role=tree] .badge` to read `complete`, not for any `complete` text. Traffic rows can arrive after the run completes, in arrival order, so numbers can be slightly out of order.
- Toasts such as `Run started` and `Template saved` cover the bottom right; wait them out (`waitNoText`, `timeoutMs` 20000) before a screenshot or a click there.
- Doctor and reset treat an open `.armory-drawer-box`, and an open confirm such as `Delete Template`, as residue. End each recipe with the drawer closed (Esc, or `Close the drawer`).
- Armory traffic goes through the proxy listener, so the listener must be online.
