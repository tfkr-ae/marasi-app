# Request interception

## Sub-features

- Lua interception rules for requests, responses and WebSocket messages
- The Intercept all toggle, and the Stream intercept switch for stream messages and trailer blocks
- The dock: every intercepted item, grouped by host, with picks and `Forward n` / `Drop n`
- The item workspace: edit, Forward, Forward + intercept response, Drop
- Items whose client left
- HTTP intercepted items, including dropped WebSocket upgrade responses
- The WebSocket modal's Checkpoint tab: a separate per-connection message queue
- Stream messages and trailer blocks of streamed pairs (`STREAM`, `TRAILER`), also listed in the Messages modal's Checkpoint tab

## How to get to it (user POV)

Select the Checkpoint rail item or press `Command+4`. With items held, the rail item carries a count badge and its title reads `Checkpoint · N intercepted`.

The page is a dock and a workspace:

- **Dock.** The header (`.dock-header`) reads `Intercepted n`, with `Expand all` and `Collapse all`; collapsed, the strip reads `Intercepted`. Below it sit the `Filter host or path` search (a host match keeps the host's items, otherwise matching paths; ↑/↓ walk only what it shows; nothing left reads `Nothing matches`), `Forward n` / `Drop n` (`.cp-forward-n`, `.cp-drop-n`), where n counts the picked items, or every item when none are picked, whatever the search shows, and the `Intercept all` and `Stream intercept` toggles. The tree groups entries (`.cp-entry`) by host. Each shows `REQ`/`RES`/`WS`/`STREAM`/`TRAILER`, the method, status or direction, the path, ● (title `Edited`) when edited, `!` on a parse error, and how long it has been intercepted. A click selects; ⌘-click and shift-click pick (`N picked`, `Clear`). With nothing held, the tree reads `Nothing intercepted`.
- **Workspace.** An `Items | Rules` switch at the top. Items shows the title (`#pair · METHOD path`, or `METHOD path` for a held request, which has no pair number yet), the line `host · intercepted 1m ago · item i of n`, and `Forward`, `Forward + intercept response` (requests only, and not a request whose body arrives as messages) and `Drop`. Below is the request | response split: the intercepted side is marked `Intercepted` and editable, with `Revert` once edited. A held request's response side reads `Not sent yet`. With nothing held, Items shows `Nothing intercepted` and an `Edit rules` button. Rules shows the full-width Lua editor and `Update rules`, with `Not applied` (and ● on the Rules tab) until the editor matches the applied rules.

Palette commands and shortcuts:

| Command | Shortcut | View |
| --- | --- | --- |
| `Toggle Rules` | `⌘P` | either |
| `Edit Rules` | `⌘E` | Rules |
| `Update Rules` | `⌘↵` | Rules |
| `Edit Intercepted Item` | `⌘E` | Items |
| `Forward Intercepted Item` | `⌘↵` | Items |
| `Drop Intercepted Item` | `⌘D` | Items |
| `Forward + Intercept Response` | `⌘⇧↵` | Items |
| `Toggle Stream Intercept` | `⌘T` | either |
| `Forward Picked Items` | `⌘⇧F` | either |
| `Drop Picked Items` | `⌘⇧D` | either |
| `Show Logs` | `⌘L` | either |

`⌘↵` and `⌘E` act on what the open view shows: in Rules they apply and edit the rules, in Items they forward and edit the selected item. The `⌘K` menu lists only the open view's actions beside the page's.

Global `⌘⇧I` toggles Intercept all. ↑/↓ outside an editor move the selection in the tree's order.

Shortcuts: every menu shortcut for this feature is a catalog action in context `checkpoint`, `checkpoint.item` (Items view) or `checkpoint.rules` (Rules view) (and the WebSocket modal's `websocket.checkpoint` tab) in `frontend/src/lib/keybindings/catalog.js`; the Marasi menu (`⌘K`) on the page lists them with their current keys.

## Driving it with Chrome CDP

Run `scripts/drive.sh checkpoint` for route proof, with or without held items. Its marker is `Intercepted`, the dock's header or strip label.

Rules run without Lua's `string` library: `string.sub`, `path:find` and the like fail. Match paths with equality or a table lookup on `request:path()`, or with `marasi.strings`. Proven rule sequence, with `Intercept all` off:

```json
{"name":"narrow-rule","steps":[
 {"text":"Rules"},{"waitSelector":"div[data-language=lua]"},{"waitText":"interceptRequest"},
 {"click":"div[data-language=lua]"},{"key":"cmd+a"},
 {"insert":"local held = { [\"/cp-a\"] = true, [\"/cp-b\"] = true, [\"/cp-c\"] = true }\nfunction interceptRequest(request)\nreturn held[request:path()] == true\nend\nfunction interceptResponse(response)\nreturn false\nend\nfunction interceptWebSocketMessage(message)\nreturn false\nend"},
 {"waitText":"Not applied"},
 {"text":"Update rules"},{"waitText":"Rules updated"},{"waitNoText":"Not applied"},
 {"text":"Items"},{"waitText":"Nothing intercepted"}]}
```

Serve an upstream that logs each request it receives, such as `python3 -I -m http.server 18765 --bind 127.0.0.1` run from an empty directory. Start each sender in the background and record its timing, one at a time, in this order: `curl -s -o /dev/null -w 'status=%{http_code} at=%{time_total}s\n' -x http://127.0.0.1:<proxy port> http://127.0.0.1:18765/cp-a &`, then `/cp-b`, then `/cp-c`. A sender must finish only after its forward. A dropped request never reaches the upstream, and its sender gets status `200`.

With `/cp-a`, `/cp-b` and `/cp-c` held, the shortcuts:

```json
{"name":"shortcuts-forward","steps":[
 {"waitText":"item 1 of 3"},{"waitText":"/cp-a"},
 {"key":"cmd+shift+enter"},{"waitText":"404"},{"waitText":"item 1 of 3"},
 {"click":".cp-entry","hasText":"404"},{"waitText":"item 3 of 3"},
 {"key":"cmd+enter"},{"waitNoText":"404"},{"waitText":"item 2 of 2"},
 {"click":".cp-entry","hasText":"/cp-b"},{"waitText":"item 1 of 2"},
 {"click":".cp-entry","hasText":"/cp-c","modifiers":["cmd"]},
 {"waitText":"2 picked"},{"waitText":"Forward 2"},
 {"key":"cmd+shift+f"},{"waitText":"Forwarded 2"},{"waitText":"Nothing intercepted"}]}
```

`⌘⇧↵` forwards `/cp-a` and holds its response, which joins the tree last as a `RES 404` entry. After a forward or drop the selection moves to the next item in hold order, or to the previous one when the last item left.

Hold `/cp-a` and `/cp-b` again. `Drop n` asks; `Drop` on one item doesn't. The recipe runs `Drop Picked Items` from the Marasi menu; `⌘⇧D` (`cmd+shift+d`) also reaches the page on Linux and opens the same confirmation:

```json
{"name":"drop-n","steps":[
 {"waitText":"Drop 2"},
 {"key":"cmd+k"},{"waitSelector":"#commandmenu"},{"click":"#commandmenu"},{"key":"cmd+a"},{"insert":"drop"},
 {"click":"dialog[open] button","hasText":"Drop Picked Items"},{"waitText":"Drop 2 intercepted items?"},
 {"text":"Drop","within":".modal-footer"},{"waitText":"Dropped 2"},{"waitText":"Nothing intercepted"}]}
```

Edits and a client that leaves: hold `/cp-a`, then `/cp-c` with `curl -m 15 …`, so its client gives up while held.

```json
{"name":"edit-forward-and-leave","steps":[
 {"waitText":"item 1 of 2"},{"waitText":"GET /cp-a"},
 {"click":".cp-request .cm-content"},{"key":"cmd+a"},{"insert":"GET http://127.0.0.1:18765/cp-edited HTTP/1.1\nHost: 127.0.0.1:18765\n\n"},
 {"waitSelector":".cp-entry [title=Edited]"},{"waitText":"Revert"},
 {"text":"Forward"},{"waitText":"GET /cp-c"},{"waitText":"item 1 of 1"},
 {"click":".cp-request .cm-content"},{"key":"cmd+a"},{"insert":"GET http://127.0.0.1:18765/cp-lost HTTP/1.1\n\n"},
 {"waitSelector":".cp-entry [title=Edited]"},
 {"waitText":"GET /cp-c dropped · client left · edit lost","timeoutMs":20000},{"waitText":"Nothing intercepted"}]}
```

The upstream logs `/cp-edited`, never `/cp-a` or `/cp-lost`.

The `dropped · client left` toast shows on any page, once. To prove it, turn `Intercept all` on, go to the Ledger, hold a request with `curl -m 6 …`, and wait for `GET /cp-leave dropped · client left` (`timeoutMs` 20000) while the badge goes.

A held response shows the request it answers on the left, read-only and prettified by the shared toggle (`.cp-request`, `[data-testid=pane-prettify-request]`, `⌘⇧J`). To prove that viewing changes nothing sent, forward it unedited and compare the client's bytes with the origin's.

The held side's own Prettify is an edit (`[data-testid=pane-prettify-request]` for a held request or client message, `-response` for a held response or server message): `aria-pressed` starts `false` whatever the setting, turning it on shows `Revert`, and turning it off or `⌘Z` gives back the exact bytes. To prove what is sent, serve a raw-socket origin that keeps each request's bytes, forward, and compare the body with the editor's text (`document.querySelector(".cp-request .cm-content").cmTile.view.state.doc.toString()`), with a non-ASCII value and `9007199254740993` in it. A `Content-Length` that was right follows Prettify and typing in the body, and an edit keeps every line ending it doesn't touch. Proven 2026-12-22 for requests, responses, WebSocket, Connect JSON and SSE messages.

Each edit is checked for parse errors synchronously: insert `BROKEN` into `.cp-request .cm-content`, and Forward is disabled with the parse error under the editor; press `cmd+enter` and wait for `Edit doesn't parse` with the item still held. A Forward or Drop of an item that already left removes it with the toast `Already gone`.

The Items | Rules switch and focus, with one item held:

```json
{"name":"switch-keys","steps":[
 {"waitText":"item 1 of 1"},
 {"key":"cmd+p"},{"waitSelector":"div[data-language=lua]"},{"waitText":"Update rules"},
 {"key":"cmd+p"},{"waitText":"item 1 of 1"},{"waitNoSelector":"div[data-language=lua]"},
 {"key":"cmd+alt+v"},
 {"key":"cmd+p"},{"waitSelector":"div[data-language=lua]"},
 {"key":"cmd+e"},{"waitSelector":".cm-content[data-language=lua]:focus"},
 {"key":"cmd+p"},{"waitText":"item 1 of 1"},
 {"key":"cmd+e"},{"waitSelector":".cp-request .cm-content:focus"},
 {"key":"cmd+alt+v"},
 {"click":".cp-meta"},{"waitNoSelector":".cm-content:focus"},
 {"key":"cmd+e"},{"waitSelector":".cp-request .cm-content:focus"},
 {"key":"cmd+enter"},{"waitText":"Nothing intercepted"}]}
```

CodeMirror puts `data-language` on `.cm-content`, so `div[data-language=lua] .cm-content` matches nothing.

### WebSocket upgrade drop

Narrow `interceptResponse` to the upgrade path (`return response:request():path() == "/ws-drop"`), start the upgrade, select its `RES 101` entry, and click `Drop`. The Ledger row then shows the neutral slashed icon titled `Upgrade response dropped` and cannot open a stream (see [ledger/websocket.md](ledger/websocket.md)). Drop the response, not the request: a dropped request never reaches the response pipeline, so it does not set `dropped`.

### WebSocket messages

A held WebSocket message shows in the dock as a `WS` entry under its connection's host. Its workspace shows the connection (host, path, direction, opcode) on the left and the editable message on the right.

The WebSocket modal's Checkpoint tab keeps its own per-connection queue. Open the upgrade's WebSocket modal from the Ledger and select `Checkpoint`. The toolbar shows `Queue empty`, `1 message queued`, or `N messages queued`, and the buttons `Forward` (`⌘↵`, `Forward WebSocket Message`), `Intercept On`/`Intercept Off` (`⌘I`, `Toggle WebSocket Intercept`), and `Drop` (`⌘D`, `Drop WebSocket Message`). An empty queue reads `No WebSocket messages in the interception queue`. A held message shows its direction (`Client to server`/`Server to client`), opcode, time, the same properties grid as Stream, and an editable payload.

Prove each path on one connection: turn `Intercept On`, send a message, then forward one unchanged, edit and forward another (the peer receives the edit), and drop a third. In Stream, forwarded rows read `Forwarded intercepted message` on hover and the dropped row is struck through with the `Dropped` flag. Turn `Intercept Off` afterwards.

#### The page and the modal stay in step

A forward or drop on either side, or by another client of the service, streams `checkpoint.forwarded` or `checkpoint.dropped`, so both sides drop the message. To prove the page follows another client, settle a held item with `curl` against the control API (`POST /checkpoint/{id}/drop`, see SKILL.md) and wait for `Nothing intercepted`; `POST /checkpoint/intercept` with `{"intercept":true}` shows `Intercept all is on` the same way. A real connection needs no npm package: from a scratch directory outside the repo, run a Node upstream that answers the upgrade with `101` and logs each text frame it receives, and a Node client that opens a raw TCP socket to `127.0.0.1:<proxy port>`, sends `GET http://127.0.0.1:<port>/socket HTTP/1.1` with the upgrade headers, and writes a masked text frame for each line appended to a control file. Run both in the background and stop them yourself before `cleanup.sh`.

The upgrade's `101` row has no content type and reads as `application/octet-stream`, which the default Types filter shows, so the row is visible without changing Types.

Open the modal and turn interception on:

```json
{"name":"ws-on","steps":[
 {"click":".ledger-row","hasText":"/socket"},{"waitSelector":".ledger-drawer"},
 {"click":".ledger-drawer-copy-cluster [aria-label=\"Open messages\"]"},{"waitText":"Connection"},
 {"text":"Checkpoint"},{"waitText":"Queue empty"},{"text":"Intercept Off"},{"waitText":"Intercept On"}]}
```

Send one message, then forward it from the modal. The rail badge clears with the modal still open, and the Checkpoint page then reads `Nothing intercepted`:

```json
{"name":"modal-forward","steps":[
 {"waitText":"1 message queued"},{"waitSelector":"[data-testid=checkpoint-badge]"},
 {"click":"button","hasText":"Forward","within":".card"},{"waitText":"Queue empty"},
 {"waitNoSelector":"[data-testid=checkpoint-badge]"},{"key":"escape"},{"waitNoText":"Queue empty"}]}
```

Then on the Checkpoint page, send another and forward it with `{"waitSelector":".cp-entry","hasText":"WS"}`, `{"click":".cp-forward"}`, `{"waitText":"Nothing intercepted"}`. Back in the Ledger, reopen the modal's `Checkpoint` tab: it reads `Queue empty`, not `1 message queued`. `Drop` in the modal clears the badge the same way, and the upstream never logs the dropped message.

### Stream messages and trailer blocks

Get a gRPC call with the harness in [ledger/streamed-pairs.md](ledger/streamed-pairs.md). Turn on `Stream intercept` in the dock (or `⌘T`, which Chrome keeps on Linux, or `Toggle Stream Intercept` in `⌘K`); it holds every stream message and trailer block, of every streamed pair, in turn. A held message is a `STREAM` entry (`C→S` or `S→C`) whose workspace shows the pair (host, path, direction, framing, flags, compressed) on the left and the message's protobuf text form on the right; a trailer block is a `TRAILER` entry edited as `name: value` lines. A refused text form keeps the item held, toasts `Refused by Marasi` and marks the line and column. Dropping a trailer block ends that direction with no trailers. Turning Stream intercept off does not release what is held.

The same items show in the Messages modal's Checkpoint tab for their pair, from the same store: an edit made in one view shows in the other, and either can forward it. Proven: rewrite a held trailer block to `grpc-status: 5` in the modal, open the `TRAILER` entry here (it shows the edit and ● `Edited`), click `.cp-forward`, and the client ends `grpc-status 5`.

With `Intercept all` on, a gRPC call's request head is held as an ordinary `REQ` item with the note `Body arrives as messages · grpc`, and no `Forward + intercept response` (`⌘⇧↵` does nothing on it).

### The item editor menu

A right-click in a held item's request or response editor opens the editor menu (`dialog.editor-selection-dialog`, see [ledger/drawer.md](ledger/drawer.md)): the selection's `Copy` and `Send to CyberChef`, the clicked header's `Hide <header>`, then the held item's own menu (`frontend/src/lib/checkpoint/itemMenu.js`): `Forward` (`⌘↵`), `Forward + intercept response` (`⌘⇧↵`, requests only), `Drop` (`⌘D`), `Copy URL` (greyed `No URL yet`) and `Revert edit` (greyed `No edits`). Marasi holds a request without its scheme, so a held request's `Copy URL` is `http://` for a host on port 80 and `https://` otherwise unless the request carries `:scheme` (`frontend/src/lib/checkpoint/items.js`; from source, not driven). Proven 2026-12-09 on a held `/cp-b` request, right-click on its `Accept` header line: `Header` / `Accept`, `Hide Accept`, `Forward`, `Forward + intercept response`, `Drop`, `Copy URL`, `Revert edit`.

### Rules that need approval

Rules this machine never approved hold nothing until approved. To get there without a second machine, store rules, then revoke them: `PUT /checkpoint/script` with `{"lua_content":…}`, `GET /rigs/trust` (its `checkpoint_scripts` lists the digest), `DELETE /rigs/trust/{digest}`. `checkpoint.script.updated` announces the revocation (and any script update or reset from another client) live, so an open Checkpoint page updates without a restart while keeping unapplied editor edits. For rules that really came with a project, export one from a second config dir ([extensions.md](extensions.md), "A shared project"). Approve sends the reviewed `digest`; if the script changed before approval, Marasi refuses with `409 checkpoint_script_changed`, the app re-reads and shows the new script, and toasts `Rules changed, review them again`.

```json
{"name":"approve-rules","steps":[
 {"waitText":"Rules need approval"},{"text":"Review rules"},
 {"waitText":"Came with the project · needs approval"},
 {"click":".cp-approve-rules"},{"waitText":"Rules approved"},{"waitNoSelector":".cp-rules-approval"}]}
```

Before approving, turn `Intercept all` on and hold a request: the switches work without the rules. Rules that don't load refuse with the Lua error in a toast that stays (`Update rules`), or show it in `.cp-rules-error` once approved.

## Gotchas

- Broad rules can hold unrelated traffic. Use a unique verification host or path.
- `Intercept all` holds every HTTP request and response regardless of a narrow Lua rule, but only while Checkpoint is enabled (`POST /checkpoint/enable`).
- An edit that doesn't parse shows under the intercepted pane and as `!` in the tree; Forward is disabled until it parses. `Forward n` skips such items (`Forwarded 1 · 1 skipped`). An item whose forward or drop the service refuses stays held and counts as `· 1 failed` in a warning toast.
- Wait for an item's own text (`item 1 of 2`, its path) before acting: items arrive through the service's `checkpoint.held` event, after the sender starts.
- A request left intercepted keeps its client waiting during cleanup.
- With Vim mode on (the verification config), a shortcut pressed while a CodeMirror editor has focus still runs when an action takes it (`editorVimApp.js` leaves those keys to the app before Vim sees them). A key no action takes in the current context stays with Vim.
- WebSocket interception has its own `Intercept On`/`Intercept Off` toggle, independent of `Intercept all`; both need Checkpoint enabled. The toggle is process-global and holds every message on every connection; the modal's queues are per connection. With it off, `interceptWebSocketMessage` in the Lua rules decides.
- It holds both directions. Behind an upstream that echoes, forwarding a client message queues the echo (`Server to client`) at once, so the modal reads `1 message queued` again, not `Queue empty`. Use a logging-only upstream for the recipe above, or drop the echo next.
- The modal's Inject and `Close Connection` go through the service by the connection's id. An injected message shows in Stream in the accent colour, an echo of it arrives live, and Close sends `1000` to both peers; the Inject tab then reads `Connection Closed`.
