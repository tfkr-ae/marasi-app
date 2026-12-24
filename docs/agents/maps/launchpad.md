# Launchpad

Which files work together on the Launchpad page, how a launch travels through Go and back as events, and where an entry action goes. Names are functions and files, so search for them.

## Files

- `frontend/src/routes/launchpad/+page.svelte` wires everything together: the dock and tree, the workspace, the entry menu, every action function, and `launchpadMenu` for `useMenuActions` and ⌘K.
- `frontend/src/stores/createLaunchpadStore.js` holds the state, the selectors and the event reducers. It takes its API as an argument: `frontend/src/stores/launchpadApi.js` over the service client, bound in `launchpadStore.js`.
- `frontend/src/lib/launchpad/`:
  - `LaunchpadTree.svelte` handles selection and drag-to-move. A row, like a side of `LaunchpadCompare.svelte`, is labelled by `entryLabel` (`format.js`): the entry's `Name`, else its `Path`. Only `GET /launchpad/{id}` carries the name, so an entry added from a `request` event shows its path until the list is read again. The row's tooltip describes the request, so it keeps the path;
  - `LaunchpadWorkspace.svelte` is the draft editor (`lib/prettify/EditableText.svelte`, whose Prettify is an edit through `updateDraft`; see `ui.md`); its response pane resolves its view state through `responseView.js` (`launchpadResponseView`), shows the text through `ShownText` (Prettify, see `ui.md`), offers a sticky Raw | Render toggle (`lib/render/ResponseModeToggle.svelte` + `ResponseRenderPane.svelte`, toggled via `launchpad.toggle-render` / ⌘R), and loads ended SSE responses through the shared `stores/joinedResponseStore.js` (keeping request replay on `GET /traffic/{id}/request/joined` and showing both the terminal status and joined events for cancelled launches that captured complete SSE events);
  - `LaunchpadCompare.svelte` shows A against B, both prettified or neither (`lib/prettify/shownPair.js`), with the diff from `lineDiff.js` in a worker. Its Prettify and Wrap lines buttons are those of the side on show (Request or Response). See Compare by bytes;
  - `ResponseBar.svelte` is the response pane's bar, always one line: status · length · response time, then Raw | Render, Prettify and Wrap lines (`PaneToggles`), Send to CyberChef and Browser view. What doesn't fit at the pane's width and the text size moves into a popover behind a ⋯ button, in the order of `BAR_DROP_ORDER` in `responseBar.js` (Browser view first, then Send to CyberChef, the time, Raw | Render, the length, and last Prettify and Wrap lines; the status always shows, and a wrap paused by a long line is an amber dot on its button). `hiddenBarParts` decides from widths read off an invisible ruler, so a part added to the bar also needs a ruler entry, a popover row and a place in that order. Android's Back closes the popover first (`openPageSheet`). The time runs from the pair's `requested_at` (Marasi's proxy took the request) to its `responded_at` (the whole response had arrived), so it includes any time the request spent intercepted in Checkpoint; `responseMillis` keeps the digits Go writes past the millisecond, and `durationText` shows it in milliseconds (`format.js`). An entry's tooltip in the tree carries the same time (`entryTimeText`);
  - the workspace's right-hand column shows the selected entry's response or its note (`sidePane`, the `ResponseNoteSwitch` tabs; `PairNote`, see `ui.md`). View Notes (`launchpad.view-notes`, ⌘⇧N) toggles it through the workspace's `toggleNote`. On a phone the panes are Request | Response | Note (`narrowPane`, `narrowPanes`), with Target before Request while Advanced is on, on a track the tabs and a horizontal swipe move (`swipePanes` in `lib/paneSwipe.js`), and a right swipe on the first pane opens the launchpad dock (`pullDock`, the dock's `pullHandoff`; a left swipe on the dock closes it);
  - `entryMenu.js` (`entryMenuFor`) describes the entry menu in the same item shape as the Ledger's `rowMenu.js`, drawn by the same `RowMenu.svelte`. Its Finding and Test case submenus come from `recordItems`, which wraps the Ledger's shared `linkMenu`;
  - `launchpadMenu.js` (`launchpadMenuFor`) describes the launchpad menu, a launchpad row's context menu, in the same shape, with `recordItems` from `entryMenu.js`;
  - the other files are pure helpers.
- Search: the tree's text becomes one quoted traffic query (`lib/launchpad/entrySearch.js`), which the store sends, debounced, as one `GET /launchpad/search?q=` (`searchEntries`): `{launchpad_id: [request ids in entry order]}`. An `invalid_query` refusal is positioned in the typed text, as `/traffic/query`'s is, and shows as the tree's search error.

## A launch

1. `launch` on the page calls the store's `launch`, which posts `/launchpad/{id}/launch` (`launchpadApi.js`). Its launch id is also the new entry's pair id. A streamed pair's stored request has an empty body, so `getRawDetails` reads the request Marasi joins from its messages (`GET /traffic/{id}/request/joined`); while the request is still streaming that refuses with `stream_request_open`, the details keep the stored request marked `RequestStreaming`, and the store's `launch` reads it again and throws the same code when it still is (`lib/launchpad/streamRequestOpen.js`; the page toasts "Request still streaming").
2. The service publishes `launch.started` and then `launch.completed`, `launch.cancelled` or `launch.failed`. `launchpadStore.js` passes them to `onLaunchStarted` and `onLaunchFinished`.
3. The new entry arrives as a `request` event (`onRequest` in the store).

While a launch is pending, Marasi refuses to move or remove its pair, or to delete its launchpad. Go reports that as `launch_pending` through `launchpadError`. The store then reads the pending launches again (`PendingLaunches`), and the page explains the refusal with the helpers in `frontend/src/lib/launchPending.js`, which the Ledger shares. `entryMove.js` handles the codes for stale views.

A launch shows its response: the workspace's `followLaunch` follows `latestLaunchByLaunchpad`, the id of each launchpad's newest launch. Don't use `pendingLaunchOf` for that. The events of a launch that takes a few milliseconds come in one read of the stream, and are applied before Svelte draws, so nothing ever sees it pending.

A launch sends the draft as it was when Launch was pressed: the page ends a running Prettify scan (`cancelPrettify`), and an edited draft whose streamed entry is read again first keeps the text of the press.

## Advanced: the launch target, Raw and Hex

Advanced (the header's `.lp-advanced` button, ⌘⇧A) shows how a launch is sent: the launch target, SNI, and HTTP, Raw or Hex.

- **Whether it is on** is app-wide and saved: `advanced` in the `launchpad_dock` layout area (`lib/workspaceLayout.js`, beside `autoHide`). `launchpadStore.js` hands it to `createLaunchpadStore` as `{ advanced }`, the store mirrors it as `state.advanced`, and `setAdvanced` changes it (it returns why when it refuses, see Hex). `clear` keeps it.
- **Send settings** live in the draft as `send` (`{ target, sni, raw, alpn, wait, connectionId }`, as typed, absent until one is set; `DEFAULT_SEND`). Read them with `sendOf`, change them with `setSend` and `setTarget` (which takes a pasted URL apart and sets HTTPS in the same change). A new draft keeps them from the one it replaces (`makeDraft`), unless Advanced is on and it takes its entry's (see Entries bring how they were sent). A move takes them to the target launchpad, an orphaned draft keeps them, and a project switch clears them. TLS stays the draft's `useHttps`.
- **Rules** are pure, in `lib/launchpad/sending.js`: `parseTarget`, `hostOf` (the request's `Host` or `:authority`), `sendProblem` (why the settings can't be sent, `{ field, text }`) and `launchBody`, the one place that builds the body of `POST /launchpad/{id}/launch`. With Advanced off, the store passes `send` as null, which gives the plain body. `sendProblemOf(state, id)` is `sendProblem` while the controls show. It disables Launch, ⌘↵ toasts it, and the store's `launch` throws it.
- **Controls.** `TargetStrip.svelte` is the line under the header (desktop and tablet) and `TargetPane.svelte` the phone's Target pane. Both draw `SendField.svelte` and call the store. ⌘L (`launchpad.focus-target`) runs the workspace's `focusTarget`. The Target pane sits left of the track at `--pane-index` -1, so turning Advanced on doesn't move the other panes.
- **HTTP | Raw | Hex** (`SegmentedControl` in the request's bar, ⌘B `launchpad.toggle-raw` for the first two) are views of one draft (`docs/adr/2026-12-24-http-raw-and-hex-are-views-of-one-launchpad-draft.md`). `viewOf(state, id)` gives "http", "raw" or "hex", always "http" while Advanced is off; `setView` and `toggleRaw` change it, and return why when they refuse; the page toasts that. The one text editor stays mounted. In Raw it shows line endings (`lib/prettify/lineEndingMarks.js`, hidden with the foot's `\r\n` toggle, a choice kept until the app closes) and hidden headers, `Content-Length` doesn't follow typing, and Prettify isn't offered.
- **Hex** is `draft.hex` (`lib/launchpad/draftHex.js`): `{ base64, typed, isText }`, null or absent outside it. `base64` is what a launch sends, null while `typed` isn't whole hex (`sendProblemOf` then has the field "hex", which `RequestFoot` shows). `HexPane.svelte` draws it, with `hexEditing.js` (the CodeMirror extension: layout, offsets, readable characters, its own undo) and `hex.js` (hex to bytes and back); without `onInput` it is read-only, for any bytes.
  - `updateHex(id, typed)` takes what the pane holds and returns the text to put in the text editor with `EditableText`'s `replaceText`, an edit that undo takes back. The hidden text editor keeps its size under Hex: with none, CodeMirror draws all of a long insert at once.
  - `draft.raw` is meanwhile the last text that held the bytes. For what is being sent, such as its Host, use `sentText(draft)`.
  - While text can't hold the bytes (`isText`), `setView`, `toggleRaw` and `setAdvanced(false)` refuse. `setAdvanced(false)` also refuses for another launchpad's unsaved ones.
  - An entry whose stored bytes aren't text opens in Hex while Advanced is on. `seededDraft` does it for a new draft, and `openInHex` when Advanced turns on or an edit is taken back. Make a draft from an entry with `seededDraft`, never `makeDraft`.
- **What a raw launch sends** is the text in Raw and `hex.base64` in Hex. `Request.StoredBase64` is on every pair's details; `Request.RawBase64` is something else: a joined streamed request's bytes, which a plain launch of it sends. The page and the button skip the listener check for a raw launch.
- **Unsaved.** `updateDraft` in Raw and `updateHex` mark the draft as `exact`, and `isDraftDirty` then compares its bytes too. The mark goes when the draft is reverted or seeded again, and stays when an entry arrives over a draft typed in since its launch.
- **The foot** (`RequestFoot.svelte`, Raw and Hex) has the byte count, a `Content-Length` that doesn't match (`lengthGap`, over bytes) and, except on a phone, the read time, which `TargetPane` has there. ALPN shows for Raw over TLS, in both controls.
- **Raw entries.** `Metadata.raw` marks them. In `format.js`, `entryMethodText` reads RAW for one without a method, and `entryStatusText` a dash for one done without a status (`endedWithoutStatus`: a reply that isn't HTTP, or none), which Group by status files under "no status". The response pane then says "No response".
- **An older Marasi** has no launch connections, and no launch targets either. `populate` and `resync` list them (`launchConnections` in `launchpadApi.js`): a 404 means there is no route, and so does a 400, because there `GET /launch/{id}` takes the path. `state.launchConnections` is then false, `needsMarasiUpdate` shows "Marasi needs an update" in place of the controls, and launches stay plain. Any other failure leaves it as it was.

To add a send setting, give it a default in `DEFAULT_SEND`, a rule in `sendProblem` and `launchBody`, and a field in both controls. If Marasi records it with the pair, add it to `settingsOfSent`, `howText` and `sendsAlike` too.

## Launch connections

One socket that carries launches from any launchpad. `state.connections` is the open project's list, open and closed ones, in `toConnection`'s shape (`launchpadApi.js`); `send.connectionId` in a draft names the one it uses. The words and rules are pure, in `lib/launchpad/connections.js`.

- **What a launchpad is on** is `connectionOf(state, id)`, null while Advanced is off. `httpsOf` is what the HTTPS switch shows: the connection's TLS, with the switch disabled and `setUseHttps` doing nothing. The draft's own target, SNI and HTTPS stay underneath and come back when it leaves (`useConnection(id, null)`).
- **The list** is read by `loadLaunchConnections` (`populate`, `resync`) and follows `launch.connection.opened` and `.closed` through `onLaunchConnection`. `putConnection` is the one way in: a closed connection never opens again, whatever a late answer says, and each gets a `Name` that is unique in the list and stays (its own, or its address, with `#2` and so on). An open one that a resync doesn't list is read by itself, since Marasi lists only open ones but keeps why the others closed. `goneConnections` keeps removed ones from coming back.
- **Connect** (`connect`) sends `connectBody(draft)`: `protocol: "h2"` for an HTTP/2 request in HTTP, else a plain socket, with ALPN when raw. `connectProblemOf` disables it. A draft that goes elsewhere by the time the answer comes isn't put on the new connection. `state.connecting` holds what is being opened.
- **Disconnect** (`disconnect`) closes it for everyone, and it stays listed like any other closed one. **Reconnect** (`reconnect`) opens the same again under the same name, in the same place, and moves every launchpad and orphaned draft that was on it (`replaceConnection`); the stream may bring the new one before the answer. **Remove** (`removeConnection`, closed ones only) takes its launchpads off it.
- **Refusals before a launch** are `connectionProblem`, which `sendProblemOf` gives as the field "connection": closed, raw on HTTP/2, HTTP/1.1 on HTTP/2, HTTP/2 on a plain socket, and HTTP where the origin chose another protocol. Marasi's own `connection_busy` and `connection_closed` are toasts (`connectionRefusal`); after a closed one the store reads the connection.
- **Controls.** `ConnectButton` is Connect, Disconnect or Reconnect, of one width; the page's `connectionActions` add the toasts. The strip ends with it and `ConnectionMenu`, which is there, disabled, with nothing to pick, so neither moves. `ConnectionList` is under the tree (`LaunchpadTree`, desktop and tablet, Advanced on) and in the Target pane's Over. The pane has the button at its foot, outside the scroller.

## Entries bring how they were sent

`entrySent.js` reads how an entry was sent from its details (`sentHow`: the metadata's `raw`, `target`, `connection_id` and `negotiated_alpn`, and the scheme and Host of a plain entry, which has none of these). `settingsOfSent` gives it as a draft's settings and `howText` as a line of text.

- **When a draft takes it.** With Advanced on, `takeSent` applies it as a draft is seeded: a pick, a jump, the launchpad's first draft, or the reseed after a removal or a move. `onAdvancedShown` does so for every draft that isn't unsaved when Advanced turns on. `draft.tookFrom` is the entry last taken from, so each is taken once and later changes stay until another entry is seeded. The read time isn't recorded, so it stays as it was.
- **Its connection** (`connectionFor`) is used while it is open. Otherwise the launchpad stays on the one it is on, open or closed, if that goes to the same address with the same TLS, and otherwise on none. A draft can be seeded before the connections are listed: `takeConnections` then puts it on its entry's, unless its settings changed since.
- **The launchpad's own launch** applies nothing: `selectLaunched` only sets `tookFrom`. After a launch made with Advanced off it doesn't, so turning Advanced on takes the plain entry's.
- **The view.** A plain entry opens in HTTP and a raw one in Raw, or in Hex if that was open. `withSent` keeps bytes that aren't text raw, in Hex, whatever the entry says.
- **Use** (`useSent`) applies it again without touching the draft's text or bytes, and turns Advanced on. `offersSent` says when to show it: the draft would go out another way (`sendsAlike` in `sending.js`, which compares where an empty target leads, not what is typed). With Advanced off, that is every entry that isn't plain.
- **Where it shows.** `ResponseFoot.svelte` under the response, for a failed launch too: with Advanced off only for an entry that isn't plain, with it on for every one. Its Text | Hex shows the reply's bytes in a read-only `HexPane` (`showReplyAs` in the workspace; the response bar's `mode` is then "hex", so neither Raw nor Render is picked). On a phone, `TargetPane` starts with it, and only Use comes and goes, in a place of its own, so nothing under it moves while a target is typed.
- A raw launch that ends without a reply is read again (`onLaunchFinished`): Marasi stores the protocol the origin chose only as it ends. It records one only for a launch that gave an ALPN list.

## Compare by bytes

Compare shows its two entries as HTTP, Raw or Hex. `compare.form` in the store holds the choice (`setCompareForm`); it is absent, which means HTTP, until one is picked, and lasts until Compare closes. `compareView` (`compare.js`) gives `form` and `offersForms`: the choice shows while Advanced is on, when either entry was sent raw, and while Raw or Hex shows, so there is always a way back.

- **The texts** come from `createExactPair` in `exactText.js`, which reads a request's `StoredBase64` and a response's `RawBytes` (`messageBytes`). `rawText` spells out line endings, control and format characters (`\t`, `\x00`, `\u{200b}`) and bytes that aren't UTF-8 (`\xff`). `hexText` ends a row at each line feed and after 16 bytes (8 on a phone), without offsets, so an inserted byte changes only rows of its own line of the message. Both cover the first `EXACT_LIMIT` (256 KB) of each side, and the toolbar says "first 256 KB" past it. The diff is the usual one. Hidden headers and Prettify stay off.
- **"bytes differ"** takes the count's place when no line changed but the bytes did, and opens the form `closerForm` names: Raw from HTTP, and Hex from Raw, where a typed `\r` reads like a real one.
- **The toolbar.** Every control takes its height from `height` in `LaunchpadCompare.svelte` (2rem, 2.25rem on a phone), and the switches are `SegmentedControl` in "toolbar" or "wide", of the same heights. The pane toggles keep the room of both buttons, so the switches don't move when Prettify goes. `hexColumns.js` keeps a hex row's characters together where they don't fit beside the hex.

## Another client's changes

`launchpadStore.js` routes the stream's launchpad events to the store, so a change from the CLI or another app shows without a resync. Drafts, the open launchpad and the Entry selection stay where they can.

- `launchpad.created` and `launchpad.updated` add or rename a launchpad from the payload (`onLaunchpadCreated`, `onLaunchpadUpdated`; `toLaunchpadSummary` in `launchpadApi.js`). `createLaunchpad` adds through the same `addLaunchpad`, so the app's own create, which the service may announce first, is listed once.
- `launchpad.linked`, `launchpad.unlinked`, `launchpad.entries_moved`, and `traffic.changed` (through `launchpadsChangedBy`) call `onEntriesChanged(ids)`. After `LAUNCHPAD_SETTLE_MS`, it reads the touched launchpads' loaded entry lists, and the list's summaries for those not loaded (`readSummaries`). It drops entries that left from the Entry selection, and leaves drafts alone. `null` means any launchpad: a delete, highlight, note or metadata change.
- `launchpad.deleted` (`onLaunchpadDeleted`) drops the launchpad as the app's own delete does (`forgetLaunchpad`), opening a neighbour. A dirty draft moves, in the same change, to `orphanedDrafts` (`{launchpadId, name, raw, useHttps, send, hex}`). `unsavedDraftCount` counts it, so `reportUnsavedDrafts` still asks before quitting. The page announces each one with a toast, "Another client deleted "<name>". Restore its unsaved draft?". Restore (`restoreOrphanedDraft`) creates a launchpad of that name holding the draft (and turns Advanced on for bytes that aren't text), and closing the toast discards it (`discardOrphanedDraft`).
- `launch.started` and `launch.completed`, `.cancelled` or `.failed` (Marasi's terminal statuses) record a launch from any client, so its entry arrives as one.

## Adding an entry action

1. Add the item to `entryMenuFor`, with an `actionId` if it has a shortcut. Use `unlessLaunching` to disable it for pending entries.
2. Add a branch to `runEntryAction`, which treats unknown types as a move (see its comment).
3. Add a store method, and map its API name in `launchpadStore.js` and in `fakeApi` in the tests.
4. For a shortcut, add a catalog row in `launchpad.tree` and a `launchpadMenu` entry that calls `runEntryShortcut` (see `keybindings-and-menus.md`).

## Open messages

A streamed entry (its row's `Streamed`, mapped by `toEntry`, or a full read in `detailsById` that shows it, passed as `streamedIds`) or a WebSocket upgrade offers Open messages at the top of the entry menu for one entry (`{ type: "messages", id }`, `canOpenRowMessages` in `lib/messages/open.js`). The page's `openEntryMessages` opens the Messages modal through `messagesModal`: the stream kind for a streamed entry, else the WebSocket kind with the entry's details (`ensureDetails`).

## Findings and test cases

Add to Drawing (`add-to-drawing`) and Send to CyberChef (`send-to-chef`, left out without `chef`, the page's `chefShown`) follow Copy browser view URL, for one entry; each is a submenu of New drawing or New recipe and every drawing or recipe (`documentTargetItem`), so the action carries a `target`; the page runs them with `addPairToDrawing` and with the entry's request (`ensureDetails`) through `sendPairToChef`, which records the entry as the input's source for the From bar.

The entry menu's Finding and Test case submenus sit between those and Remove. They act on the Entry selection's pairs, as the Ledger's do, and pending launches disable none of them.

- `new-finding` and `new-test-case` open the Logbook modal through `newRecord` with the entries' ids as its requests. Nothing is saved until Save. Their New items carry the `launchpad.tree.create-finding` and `launchpad.tree.create-test-case` shortcuts (⌘⇧F, ⌘⇧T), which `runEntryShortcut` runs like the Order ones. `recordItems` takes the ids as `newActionIds`, so a menu without shortcuts leaves them out.
- `link-finding`, `unlink-finding`, `link-test-case` and `unlink-test-case` carry `{ id, title }`. `runRecordAction` on the page calls the store's `linkEntriesToRecord` or `unlinkEntriesFromRecord(ids, kind, recordId)`, with `kind` "finding" or "test_case". `LINK_ACTIONS` maps each type to its direction, noun and kind. `changeLinks` words success and an unchanged result as the Ledger does (`linkedText`, `unchangedText`), but a failure always offers Retry: a launchpad's selection is always `{ ids }`, so the Ledger's case that builds a job can't happen, and the spec wants a retry.
- The store sends an `{ ids }` selection to its API's `linkEntriesToRecord` or `unlinkEntriesFromRecord`, which `launchpadStore.js` maps to `LinkTraffic` and `UnlinkTraffic` through `relinked` (`stores/relinked.js`, shared with the Ledger). `relinked` reloads that kind's list, so the checkmarks are right the next time the menu opens.

## The launchpad menu

Right-clicking a launchpad row in `LaunchpadTree.svelte` calls the page's `openLaunchpadMenu`, which first loads a collapsed launchpad's entries with the store's `loadEntries`, so the link states are never unknown. Only the latest right-click opens its menu (`latestRequest` in `frontend/src/lib/latestRequest.js`), and an entry right-click supersedes it too. The menu acts on that launchpad, not the open one, and changes neither the open launchpad, its draft nor the Entry selection. The tree outlines the row while the menu is open (`menuLaunchpadId`). A second `RowMenu` on the page draws it.

- `launchpadMenuFor({ entries, findings, testCases, pending })` gives the Finding and Test case submenus from `recordItems` over all of the launchpad's entries. For an empty launchpad, both are disabled with "No entries". `pending` says whether a launch from that launchpad is pending. A divider and Rename… (`{ type: "rename" }`) follow them.
- `runLaunchpadAction` runs an item on the launchpad the menu was opened for. The Finding and Test case items go through `runRecordAction` with all of its entry ids, so the toasts and errors are the entry menu's.
- Rename… opens Skeleton's `prompt` modal with the current name, and saving calls the store's `renameLaunchpad(id, name)`. That trims the name, does nothing for a blank or unchanged one, and keeps the description. The tree, the tab and the workspace header all read the name from the store. The header's inline edit still changes the name and description together through `updateLaunchpad`; if it is open when the menu renames its launchpad, its name input takes the new name.
- The menu ends with Delete launchpad, which `pending` disables with `DELETE_LAUNCHPAD_PENDING_HINT`. It calls the page's `deleteLaunchpad(id)`, which the tab and ⌘K reach through `deleteOpenLaunchpad`, so all three share the pending refusal, the confirmation and the dirty-draft warning. The store's `deleteLaunchpad` opens a neighbour only when the deleted launchpad was the open one.
- To add an item, append it to `launchpadMenuFor` in `launchpadMenu.js` and add a branch to `runLaunchpadAction`.

## Links to the rest of the app

- **Unsaved drafts.** `reportUnsavedDrafts` tells Go how many unsaved drafts there are (`SetUnsavedDraftCount`), so `confirmLosingWork` asks before a project switch or quitting.
- **The Ledger** reads `launchpads` and `launchesById` from `launchpadStore` for its row menu, and calls `populate` after a change. Its "Jump to Launchpad" opens `/launchpad?id=`, which `openJump` handles.
- **Project switch.** `openProject` in `frontend/src/stores.js` clears the store and fills it again.

## Decisions

- marasi `docs/adr/2026-12-24-launch-connections-are-explicit-global-handles-that-fail-closed.md`
- marasi `docs/adr/2026-10-13-launches-are-tracked-and-cancellable.md`
- marasi `docs/adr/2026-10-18-a-pending-launchs-pair-stays-in-its-launchpad.md`
- marasi `docs/adr/2026-10-18-launchpad-entry-order-is-a-fractional-key-on-the-link.md`
