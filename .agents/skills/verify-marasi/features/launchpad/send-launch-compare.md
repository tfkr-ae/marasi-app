# Launchpad: send, launch, cancel, compare, search and the tree

## Driving it with Chrome CDP

Run `scripts/drive.sh launchpad` for route proof. It requires the tree (`[data-launchpad-tree]`), which the dock paints on every visit (the dock always mounts expanded). A `launchpad` drive therefore fails while the dock is collapsed to its strip: expand it (or start the recipe before collapsing) first. Proven handoff from Ledger:

```json
{"name":"send-to-launchpad","steps":[
 {"click":".ledger-row","hasText":"/compass-allowed"},{"waitSelector":".ledger-drawer"},
 {"key":"cmd+l"},{"waitText":"to a new launchpad"},
 {"text":"Jump to Launchpad"},{"waitPath":"/launchpad"},{"waitNoSelector":".ledger-drawer"},
 {"waitSelector":"[data-launchpad-tree]"}]}
```

The Ledger keeps its selection, so its drawer is open again on the next Ledger visit; close it there before the next Ledger recipe.

Both Ledger paths, `⌘L` with one row selected and the row menu's `Send to Launchpad › New launchpad`, create a launchpad named `Request N`, and their toast's `Jump to Launchpad` opens `/launchpad?id=<id>`. The page opens that launchpad, selects its newest entry, opens its row even after `Collapse all`, and scrolls it into view. The previously open launchpad is not reselected. This also works when the toast is clicked while `/launchpad` is already open. If the id no longer exists, the page shows `That launchpad no longer exists` and keeps the current launchpad. Other launchpads can already show `entry 1 of 1`, so wait on the sent path instead:

```json
{"name":"right-click-jump","steps":[
 {"click":".ledger-row","hasText":"/seed-7","button":"right"},{"click":"[data-menu-item=launchpad]"},{"click":"[data-menu-item=lp-new]"},{"waitText":"to a new launchpad"},
 {"text":"Jump to Launchpad"},{"waitPath":"/launchpad"},
 {"waitText":"/seed-7","within":".lp-editor"},{"waitSelector":".lp-entry[aria-current=true]"}]}
```

Right-click only a row that is already in view, so the driver does not scroll the table under the open menu.

Then, on Launchpad, edit the draft and Launch:

```json
{"name":"edit-and-launch","steps":[
 {"click":"div[role=switch]:has(input[name=\"TLS Toggle\"])"},
 {"waitSelector":"div[role=switch][aria-checked=false]:has(input[name=\"TLS Toggle\"])"},
 {"click":".lp-editor .cm-content"},{"key":"cmd+a"},
 {"insert":"GET /launchpad-replay HTTP/1.1\nHost: 127.0.0.1:18099\n\n"},
 {"waitText":"Revert draft"},{"waitText":"Request draft","within":".lp-request-title"},{"waitSelector":".lp-row:has([title=\"Unsaved draft\"])"},
 {"click":".lp-launch"},{"waitText":"Request launched"},
 {"waitText":"entry 2 of 2","timeoutMs":15000},
 {"waitText":"verification-response /launchpad-replay","within":".lp-response"},
 {"waitNoText":"Revert draft"}]}
```

Launches are tracked. `Launch` returns a launch id that is the new entry's UUID; the entry is selected when its request arrives and stays pending until Marasi reports how it ended. While the open launchpad has a pending launch, the top bar's `Launch` (`.lp-launch`) becomes `Cancel` (`.lp-cancel`, spinner) in the same place. Entry rows carry `data-launch="pending|completed|cancelled|failed"`: pending shows a spinner, cancelled a ban icon, failed an alert icon whose title ends `· Failed: <reason>`; completed rows show the status code as before. The `Response` pane reads `Waiting for the response…` while pending, `Cancelled — no response` for a cancelled entry, and `Failed: <reason>` (for example `upstream_error` for a closed port) for a failed one. Keep a launch pending with a slow origin: copy the endpoint and delay its answer on `?sleep=<seconds>`, abandoning the timer when the client closes. Proven sequence, after a launchpad with HTTPS off exists:

```json
{"name":"launch-cancel","steps":[
 {"click":".lp-editor .cm-content"},{"key":"cmd+a"},
 {"insert":"GET /slow?sleep=60 HTTP/1.1\nHost: 127.0.0.1:18099\n\n"},
 {"click":".lp-launch"},{"waitText":"Request launched"},
 {"waitSelector":".lp-cancel"},{"waitSelector":".lp-entry[data-launch=pending]"},
 {"click":".lp-topbar"},{"key":"cmd+shift+."},
 {"waitSelector":".lp-launch"},{"waitSelector":".lp-entry[data-launch=cancelled]"},
 {"waitText":"Cancelled — no response","within":".lp-response"},
 {"click":".lp-editor .cm-content"},{"key":"cmd+a"},
 {"insert":"GET /closed HTTP/1.1\nHost: 127.0.0.1:18097\n\n"},
 {"click":".lp-launch"},
 {"waitSelector":".lp-entry[data-launch=failed][aria-current=true]","timeoutMs":20000},
 {"waitText":"Failed: upstream_error","within":".lp-response"}]}
```

Prove outcomes persisted with `select r.path, r.status_code, json_extract(r.metadata,'$.launch') from launchpad_request lr join request r on r.id=lr.request_id` (a cancelled launch stores its request with status `-1` and `{"status":"cancelled"}`; a closed port stores `502` with `{"reason":"upstream_error","status":"failed"}`). Switching projects or quitting ends pending launches as `failed` with reason `interrupted`.

The draft has its own Prettify (`[data-testid=pane-prettify-request]`, `⌘⇧J` in the draft): an edit, so it shows `Revert draft` and `Request draft`, never follows the setting or the request's shared toggle, and is what is launched. Off, `⌘Z` and `Revert draft` launch the original bytes again. A form or NDJSON draft has only Wrap lines, and so has one in chunks, with a comment or a second value in its JSON, with another request in its body, or laid out already. For a body over 16 KB the button comes once a worker has checked it, and follows an edit about 300 ms after typing pauses; ⌘K lists Toggle Prettify only while a button shows. A new launchpad's text has CRLFs, so a request typed from it is sent with them. A `Content-Length` that was right follows Prettify and typing in the body on screen, so an HTTP/2 launch is accepted; a wrong one goes out as typed over HTTP/2. After a launch whose text Marasi sent unchanged, Prettify stays on and can still be turned off. An edit keeps the head's line endings, mixed ones too: launch a raw request through the control API (`POST /launchpad/{id}/launch` with base64 `raw`), edit it in the page, and compare every byte at a raw-socket origin that ends a head at `\n\n` as well as `\r\n\r\n`. In Vim's normal mode a paste goes in after the selection, so press `i` first. Proven 2026-12-22.

Advanced sends a launch to a target apart from `Host`. Run an origin that answers with the `Host`, SNI and port it saw, on another port than the draft's `Host` (a second one on `::1` proves IPv6). With HTTPS on, a pasted `http://` URL turns it off and leaves only the host and port in the field:

```json
{"name":"launch-target","steps":[
 {"click":".lp-topbar h2"},{"key":"cmd+l"},{"waitSelector":".lp-target-strip input[aria-label=\"Target host and port\"]:focus"},
 {"insert":"not a host"},{"waitText":"Not a host:port","within":".lp-target-strip"},{"waitSelector":".lp-launch:disabled"},
 {"key":"cmd+a"},{"insert":"http://127.0.0.1:18100/x"},{"waitNoText":"Not a host:port","within":".lp-target-strip"},
 {"waitSelector":"div[role=switch][aria-checked=false]:has(input[name=\"TLS Toggle\"])"},
 {"click":".lp-launch"},{"waitText":"Request launched"}]}
```

The pair's metadata holds `target`. Compare the boxes of the header's controls with Advanced off and on: only the panes move, down by the strip's height, and on a phone nothing does. The choice is `workspace_layout.launchpad_dock.advanced` in the app config, so it survives `restart.sh`. For "Marasi needs an update", launch with `MARASI_VERIFY_CLI` set to a CLI built before marasi #148.

Raw sends the draft's exact bytes. Use a `node:net` origin that logs what each connection sent as base64: an HTTP server hides wrong framing. Reply without `HTTP/` to a payload that is no request, for the entry's RAW and dash. Each line ending is a `.cm-line-ending`; a click changes it (`\r\n`, `\n`, `\r`), and it is the draft's text in every check of `.cm-line`:

```json
{"name":"raw-launch","steps":[
 {"click":".lp-editor .cm-content"},{"key":"cmd+a"},{"insert":"POST /raw HTTP/1.1\nHost: 127.0.0.1:18100\nContent-Length: 6\n\nmore than six"},
 {"key":"cmd+b"},{"waitText":"Length 6 ≠ 13","within":".lp-request-foot"},{"click":".cm-line-ending","nth":1},{"waitSelector":".cm-line-ending-odd"},
 {"click":".lp-launch"},{"waitText":"Request launched"},{"waitSelector":".lp-entry-raw"}]}
```

Stop the proxy listener (`POST <control url>/listener/stop`): Launch stays enabled in Raw, is disabled in HTTP, and the bytes still arrive. `input[aria-label="Read the reply for, in ms"]` at `0` only writes, and the entry then reads "No response". For ALPN, a `node:tls` server with `ALPNCallback` logs the list it was offered. To send bytes that aren't UTF-8, launch them once through `POST /launchpad/{id}/launch` (`mode: "raw"`, base64 `raw`), pick the entry in Raw and launch it again: the origin must see the same bytes. With Advanced on, such an entry opens in Hex. Proven 2026-12-24.

Hex is the last option of `.lp-pane-request .segmented` (match the options in capitals, as they are drawn). Its editor is `.lp-hex .cm-content`; the text editor stays under it, invisible, so scope to `.lp-hex` or `.codemirror-wrapper`. Readable characters are `.cm-hex-text` inside each `.cm-line`: leave them out when reading the hex. A lone digit leaves "Unfinished hex" in `.lp-request-foot` and Launch disabled. The rows are laid out again as you type, so `insert` one row as it will show, or the driver waits in vain for its text. After `launch-target`, whose target the launchpad keeps:

```json
{"name":"hex-launch","steps":[
 {"click":".lp-pane-request .segmented button","hasText":"HEX"},{"click":".lp-hex .cm-content"},{"key":"cmd+a"},
 {"insert":"47 45 54 20 ff 00"},
 {"waitText":"Not text","within":".lp-request-foot"},
 {"click":".lp-pane-request .segmented button","hasText":"RAW"},{"waitText":"Not text, so only Hex"},
 {"click":".lp-launch"},{"waitText":"Request launched"}]}
```

The origin must see `ff00` at the end. Then drive the round trips: an edit in Hex undone with ⌘Z in Raw and in HTTP (undo and redo it in Hex first: each ⌘Z in HTTP must still change something), unfinished hex kept through another launchpad, Revert, and hex typed while a slow launch is pending. Launch an entry with a leading byte order mark too: its text looks the same as one without. Proven 2026-12-24.

Entries bring how they were sent. Seed one launchpad through the control API with a plain entry, a raw one over TLS (`"alpn":["h2","http/1.1"]`, an SNI of some 180 characters), a raw one whose reply isn't HTTP, a raw one to a closed port, and a `target` without `mode`. With Advanced off, `.lp-response-foot` shows under every one but the plain, with `.lp-use`, and HTTPS keeps its place; with it on, a pick fills the strip, the view and HTTPS, and the foot shows under the plain entry too. Change the target: Use comes back, and takes the entry's again. With an unsaved edit, Cancel must leave the strip alone. Then `.lp-response-foot .segmented` shows the reply in `.lp-reply-hex`. The long SNI must wrap, on a phone at 21 px root size too, where `.lp-target-sent` starts the Target pane, and only its `.lp-use` comes and goes. `ResponseBar`'s ruler (`.lp-bar-ruler`) holds a hidden copy of Raw | Render: leave it out of a script's selectors. Proven 2026-12-24.

Launch connections. Run a `node:net` origin that numbers its sockets and answers each write with the socket's number, one path of it slow and one that ends the socket, and an HTTP/2 one over TLS. With Advanced on, and the draft going to the first:

```json
{"name":"shared-socket","steps":[
 {"click":".lp-connect"},{"waitText":"Disconnect","within":".lp-target-strip"},{"waitSelector":".lp-connection[data-state=open]"},
 {"click":".lp-launch"},{"waitText":"socket 3, write 1","within":".lp-response"},
 {"click":".lp-launch"},{"waitText":"socket 3, write 2","within":".lp-response"}]}
```

Then launch from a second launchpad, put on the connection with `.lp-connection-menu` or a click in `.lp-connections`: the origin must see one socket. A launch while another launchpad's slow one is on it toasts "Connection busy". Launch the path that ends the socket: the strip says "Closed by the origin", Launch is disabled for both launchpads, and one Reconnect brings both back. `marasi --config-dir … launchpad connection open` and `close` must show without a reload. `.lp-connect` must have the same box as Connect, Disconnect and Reconnect, on a phone too. Over HTTP/2 write `host` in lower case: origins refuse `Host`. Proven 2026-12-24.

Layout and phones. At 1100 px wide and X-Large text, a dirty draft must leave the launchpad's name whole (`.lp-topbar h2`), with Revert draft and Compare as icons, and the page must have no horizontal scrollbar: check that no `overflow: auto` element's `scrollWidth` passes its `clientWidth`. A connection named with some 70 characters (`marasi --config-dir … launchpad connection open --host 127.0.0.1 --port <port> --name <name>`) wraps in the sidebar and the strip. In the iOS and Android apps (paired with the service by Enter manually, `10.0.2.2` for the host's loopback on Android), swipe Target | Request | Response | Note and right from Target into the sidebar, then type in To with the keyboard up. On Android Connect must sit above the keyboard; on iOS one drag of the page shows it. Connect to a closed port: its toast must sit above Connect, inside the screen. agent-device puts a keyboard without keys on the emulator, so for this set Gboard back with `adb shell ime set com.google.android.inputmethod.latin/com.android.inputmethod.latin.LatinIME`. In Compare's Hex on the folded iPhone Duo, 8 bytes fill one line with their characters whole under them. A restart of the service moves its control port, so pair again after it. Proven 2026-12-24.

Compare, with three entries and entry 3 selected (`Compare` stays disabled below two entries). Entry rows carry `data-compare="A"`/`"B"`; chips are `.lp-chip[data-side=left|right]`. Stored request lines are origin-form (`GET /cmp-one HTTP/1.1`, launched and proxied pairs alike) since Marasi 05b209c; before it they were absolute (`GET http://127.0.0.1:18099/… HTTP/1.1`). Wait on `/path HTTP/1.1`, which matches both. Request | Response is a segmented control in the strip: `{"click":".lp-compare-strip [aria-label=\"Compare the\"] [role=radio]","nth":1}` picks Request. The diff is a `@codemirror/merge` MergeView inside `.lp-diff`: changed lines carry `.cm-changedLine`, and each collapsed unchanged run is a `.cm-collapsedLines` bar (`⦚ N unchanged lines ⦚`) drawn in both panes, so click it with `"nth":1`; one click expands the run in both. Compare opens on the Response tab. With Prettify on (the default) both sides are prettified, or both stay raw when either can't be or is over 10 MB; the strip's `[data-testid=pane-prettify-response]` and `[data-testid=pane-wrap-response]` (`-request` on the Request tab) and `⌘⇧J` / `⌘⇧W` set the side on show. Only a long unchanged run collapses (`collapseUnchanged` keeps 3 lines of context beside each change and folds 4 or more), so the proven run launched `/cmp-one`, `/cmp-two` and `/cmp-three` with ten extra headers each (`X-A: 1` … `X-J: 10`), and the recipe switches to the Request tab before the click; with short requests, skip that step.

```json
{"name":"compare","steps":[
 {"text":"Compare"},{"waitText":"click any entry in the sidebar"},{"waitSelector":".lp-entry[data-compare=\"A\"]"},
 {"text":"Previous (#2)"},{"waitSelector":".lp-diff"},{"waitSelector":".lp-entry[data-compare=\"B\"]"},
 {"click":".lp-compare-strip [aria-label=\"Compare the\"] [role=radio]","nth":1},
 {"click":".lp-diff .cm-collapsedLines","nth":1},{"waitNoSelector":".lp-diff .cm-collapsedLines"},
 {"click":".lp-chip[data-side=\"left\"]"},{"waitText":"to use as the new A"},
 {"click":".lp-entry","hasText":"/cmp-one"},{"waitText":"#1","within":".lp-chip[data-side=\"left\"]"},
 {"text":"Swap A and B"},{"waitText":"#1","within":".lp-chip[data-side=\"right\"]"},
 {"click":".lp-chip[data-side=\"right\"]"},{"key":"escape"},{"waitNoText":"to use as the new B"},
 {"key":"escape"},{"waitNoSelector":".lp-compare-strip"},{"waitNoSelector":"[data-compare]"}]}
```

Compare by bytes: `[aria-label="Compare as"]` holds HTTP | Raw | Hex, shown while Advanced is on or when either entry was sent raw. Launch one request twice with `mode: "raw"`, the second without one header's `\r`: HTTP says `bytes differ` (`.lp-bytes-differ`), which opens Raw, and Raw and Hex each say `1 changed line`. An inserted byte in a header of up to 15 bytes does the same. In a request over 256 KB, both add `first 256 KB`. Two responses that differ only in a byte that isn't UTF-8 say `bytes differ` with Advanced off too. Every control in `.lp-compare-strip` must have the same height, and the switches must keep their places between HTTP and Raw. Proven 2026-12-24.

Search. The `Search launchpads` box matches launchpad names and descriptions locally on every keystroke; a match lists the whole launchpad. For entries it asks Marasi 250 ms after the last keystroke, only for 3 or more characters (shorter text shows `Type 3 or more characters to search entries.`), through `GET /launchpad/search`: the text, trimmed, becomes one quoted literal searched in `request_head` (request line plus headers, so method, path and host match), `request_body`, `response_head` and `response_body`, case-insensitively. Each launchpad with matches lists `N matching entries` (`.lp-match-count`) and only those entries, Ledger-linked pairs included. `Searching entries…` shows while a query is in flight; an invalid query or failed search shows its message in `.lp-search-error` under the box. Quotes, backslashes, `OR`, `)`, `NEAR(` and `launchpad = "x"` in the text match literally. Seed a term that appears only in a response body with a copy of the endpoint that appends a fixed word to the body (not the URL), proxy one request with it through the Ledger and `Send to Launchpad`, and launch another from a second launchpad. Proven, with `zebracorn` only in the bodies of `/orig-one?withsecret=1` (Request 1's first entry, sent from the Ledger) and `/launched-b?withsecret=1` (Request 3's second entry):

```json
{"name":"search-body","steps":[
 {"click":"input[aria-label=\"Search launchpads\"]"},{"insert":"zebracorn"},
 {"waitText":"/launched-b?withsecret=1","within":".lp-scroll"},{"waitText":"/orig-one?withsecret=1","within":".lp-scroll"},
 {"waitNoText":"/launched-c","within":".lp-scroll"},{"waitText":"1 matching entry","within":".lp-scroll"}]}
```

The editors also carry `.lp-scroll`, so `waitNoText` within it also reads the open entry's request; pick a path the open entry does not show. Hostile text (`x" OR "1 ) NEAR( launchpad = "y" \`) settles on `No matching launchpads or entries` with no `.lp-search-error`.

Tree, prompts and dock:

```json
{"name":"tree","steps":[
 {"text":"Show 4 more"},{"waitNoText":"earlier entries"},
 {"click":".lp-group-trigger"},{"click":".dock-tool-option","hasText":"Status"},{"key":"escape"},{"waitSelector":".lp-group"},
 {"click":".lp-group","hasText":"200"},
 {"click":"input[aria-label=\"Search launchpads\"]"},{"insert":"replay-1"},{"key":"escape"},
 {"click":".lp-entry","hasText":"/replay-13"},{"waitText":"Discard the draft?"},{"text":"Confirm"},
 {"text":"New launchpad"},{"insert":"Scratch pad"},{"key":"enter"},{"waitText":"Empty launchpad"},
 {"text":"Delete launchpad"},{"waitText":"Delete Scratch pad?"},{"text":"Confirm"},
 {"text":"Collapse sidebar"},{"waitSelector":".lp-strip"},{"text":"Show launchpads"},{"waitSelector":".lp-dock"}]}
```

`End of <launchpad>` appears at the bottom of the tree while the list holding the row at the top of the tree (under the sticky launchpad row) has its last entry cut off, so it needs one list longer than the tree (about 24 rows at 1600x900). The tree measures this after each render and on `scroll`, but the hidden headless page never fires `scroll` events (they run on animation frames), so after scrolling with `wheel`, cause a render, for example by clicking a visible entry. Proven with a 26-entry launchpad `22 requests` (Ledger ⌘A, `⌘L`, then four launches), every other launchpad collapsed:

```json
{"name":"end-of","steps":[
 {"wheel":"[data-launchpad-tree]","deltaY":-40},
 {"click":".lp-entry","hasText":"/a5","within":"[data-launchpad-tree]"},{"waitText":"entry 5 of 26"},
 {"waitText":"End of 22 requests"},
 {"click":"button[title=\"Jump to the end of 22 requests\"]"}]}
``` Drag-resize with `{"drag":".lp-resize","to":"<css>"}`: the dock keeps any width a drag ends at, with no minimum, up to its maximum (Launchpad 640 px, Ledger 560, Checkpoint 560, Armory 520; `frontend/src/lib/dock/dock.js`), and collapses only when the drag ends under 64 px, so dropping on the rail (`[title="Ledger"]`) collapses it. A narrow dock does not reflow: each line stays one line, text ends in an ellipsis, and buttons are cut off at its edge. A click anywhere on the strip's bare surface expands it again (its buttons keep their own actions): `{"click":".lp-strip","edge":"bottom"}`. Proven on the Ledger and the Launchpad: a drop on a sitemap host left the Ledger dock open at 171 px, a drop on `Saved queries` widened it to its 560 px maximum, and a drop on the rail collapsed it. `.lp-resize` takes no layout width: it is an 8px grab area drawn over the dock's border, so hovering it changes only that strip's colour.

Prove linkage and entry order with `select l.name, r.path, r.status_code, lr.position from launchpad l join launchpad_request lr on lr.launchpad_id=l.id join request r on r.id=lr.request_id order by l.name, lr.position`. `position` is Marasi's fractional order key (text such as `a0`, `a3G`, `Zz`): order by it, never by the pair. Proxied traffic cannot be tagged for a launchpad, so the `+1` unseen badge needs a launch whose request arrives after another launchpad is opened; the store tests cover it, and no driver sequence for it is proven yet.

**Out of scope.** `.lp-launch` and `⌘↵` ask first (`Launch out of scope?`, `Launch anyway`) when the URL the draft connects to is out of scope. `Cancel` sends nothing. After `Launch anyway`, the same URL launches without asking until the app closes or another rule decides. Seed the rule as in [armory.md](../armory.md), and launch `GET /admin/users?page=2`: the question names the URL without its query. Proven 2026-12-30.
