# Writing a Rig interface

A rig can bring a page of its own to Marasi App: one HTML file, opened from the app rail (or previewed live in Workshop). It works with the open project through `window.marasi`, within the permissions the researcher approved.

- [`starter/`](starter) is a Vite and Svelte project to copy. Any other tool works too, as long as it builds one HTML file.
- [`marasi.d.ts`](marasi.d.ts) has every method, with its arguments and results.
- [`styles.md`](styles.md) lists the classes and CSS variables.
- `marasi rig api` shows what the rig's Lua can do (and `marasi skill` covers Lua hooks, routes, and CLI workflows).

## The manifest

An interface is an entry in `manifest.json`:

```json
"clients": {
  "marasi-app": {
    "ui": "assets/web/index.html",
    "sdk": 1,
    "styles": true,
    "background": false,
    "editor": false,
    "rail": { "label": "Archive", "icon": "archive" }
  }
}
```

| Field | |
|---|---|
| `ui` | The HTML file, under `assets/`. |
| `sdk` | The SDK's version: `1`. An app that doesn't know the version doesn't open the interface. |
| `styles` | `false` leaves out Marasi's styles. `true` by default. |
| `background` | `true` starts it with the project, and the approval says so. By default it starts when it is first visited. When you add it to a version that was already approved, nobody is asked again, and it starts by itself only once the researcher turns on its switch on the Rigging page. |
| `editor` | `true` injects Marasi App's pre-bundled CodeMirror 6 + HTTP highlighting + worker-backed diff + dual-rail pair-view runtime into the rig's sandboxed view, enabling `marasi.ui.create_editor`, `marasi.ui.create_diff`, and `marasi.ui.create_pair_view`. `false` by default so non-editor rigs pay zero bundle overhead. |
| `rail` | The tile's `label` and `icon`. The rig's name and a puzzle piece by default. Keep the label to a word: at most 20 characters show, and the app adds the rig's name where there is room. |

Supported `rail.icon` names ([Lucide](https://lucide.dev/icons); unknown names fall back to `puzzle`):

`activity`, `archive`, `bell`, `book`, `bookmark`, `bot`, `braces`, `bug`, `chart-bar`, `chart-line`, `clipboard`, `clock`, `cloud`, `code`, `cookie`, `cpu`, `crosshair`, `database`, `eye`, `file`, `file-text`, `filter`, `fingerprint`, `flask-conical`, `folder`, `gauge`, `git-branch`, `globe`, `hash`, `highlighter`, `image`, `key`, `layers`, `link`, `list`, `list-checks`, `lock`, `mail`, `map`, `message-square`, `microscope`, `network`, `notebook`, `pencil`, `play`, `plug`, `puzzle`, `radar`, `regex`, `replace`, `route`, `scan`, `search`, `server`, `shield`, `shield-alert`, `shield-check`, `sparkles`, `star`, `table`, `tag`, `target`, `terminal`, `timer`, `user`, `users`, `webhook`, `workflow`, `wrench`, `zap`.

A mistake in the entry shows on the Rigging page. The rig's Lua runs all the same.

## Permissions

The interface and the Lua share the `permissions` of the manifest. Ask only for what you use: the researcher sees each one, and a new version that adds one asks again.

| Permission | What it opens |
|---|---|
| None | `ready`, `call`, `on`, `on_resync`, `log`, `store`, `info`, `settings` (`get`, `get_all`, `on_change`), `documents`, and `ui` except `ui.open`, `ui.pick_pairs`, `ui.send_to_cyberchef` |
| `ui:navigate` | `ui.open`, `ui.send_to_cyberchef` |
| `traffic:read` | `traffic`: `list`, `get`, `count`, `get_metadata`, `get_note`, `highlight_labels`, `on`; `websocket`: `list`, `get`, `get_by_request`, `messages`, `message`, `on`; `streams`: `messages`, `message`, `on`; plus `ui.pick_pairs` |
| `traffic:write` | `traffic`: `set_highlight`, `set_metadata`, `set_note` |
| `logbook:read` | `logbook`: `list_…`, `get_…`, `on` |
| `logbook:write` | The rest of `logbook` |
| `launchpad:read` | `launchpad`: `list`, `get`, `on` |
| `launchpad:write` | The rest of `launchpad` |
| `scope:read` | `scope` |
| `waypoints:read` | `waypoints`: `list`, `text`, `resolve` |
| `waypoints:write` | `waypoints`: `add`, `update`, `remove`, `set_text` |

A call without its permission is refused with the code `permission_denied`.

Each device also approves the interface itself, by the SHA-256 of its HTML. So a rig approved from the CLI (`marasi rig approve`) or via MCP (`rig_install({ dir, replace: true, approve: true, project_token })`) still asks once on first open on a device. Both `marasi rig push --watch` and MCP `rig_install({ dir, replace: true, approve: true, project_token })` hot-reload the rig with the `development` mark, so later edits reload without re-prompting while permissions stay within the package's last approval.

## Working with the project

```js
try {
  const { items } = await marasi.traffic.list({ query: 'method = "POST"', limit: 50 });
} catch (err) {
  // err.code, such as "invalid_query"
}
```

- **Names are Lua's.** Arguments and results are those of `marasi rig api`, with `null` for `nil` and a `Uint8Array` for bytes. Where Lua gives two values there is an array: `const [in_scope, rule_id] = await marasi.scope.check(url)`.
- **Your own Lua** is one call away: `await marasi.call("hosts", { limit: 10 })` runs that route of `routes.lua`. In Lua, call library functions and object methods with `:` (such as `marasi.strings:has_prefix(s, prefix)` and `req:headers():get("Host")`). An error made with `marasi:error(code, message)` arrives with that `code`. Empty Lua tables `{}` serialize as JSON `[]`; return `marasi.empty_object()` from Lua when a field must arrive as `{}`.
- **Reactive proxies (Svelte 5 `$state`):** `window.marasi` methods automatically unwrap plain-object and array `Proxy` wrappers (such as Svelte 5 `$state(...)` values) before crossing the bridge. Browser `structuredClone(...)` still throws `DataCloneError` on `$state` proxies, so prefer `$state.raw` for immutable/replaced payloads or `$state.snapshot(value)` before calling `structuredClone(...)` locally.
- **Lua modules and untrusted input:** `require("mod")` loads `lib/mod.lua` (and `require("a.b")` loads `lib/a/b.lua`); write `require("mod")`, never `require("lib.mod")`. Wrap untrusted or user-supplied `marasi.regex:compile(...)` and `marasi.encoding.json:decode(...)` calls in `pcall` inside `hooks.lua` and `routes.lua` (`local ok, re = pcall(function() return marasi.regex:compile(pat) end)`) so bad user input never aborts a hook or route. (On older `marasi` builds before the static linter tracks `pcall`-bound regexes, `re:match(...)` may emit a benign `lua_string_method` warning during pack.)
- **Events & settings reactivity:** `marasi.on` hears your own live-only events, sent with `marasi:emit` (capped at 64 KiB encoded JSON per event — send IDs or compact summaries and read larger details via a route or `documents`). Reserved events are `notify` (`{ message, open? }`) and `badge` (`{ count?, dot?, tone? }`). `traffic.on`, `websocket.on` (`message`, `opened`, `closed`), `streams.on` (`message`), `documents.on`, `logbook.on` (`logbook:read`), `launchpad.on` (`launchpad:read`), and `settings.on_change` hear Marasi's changes live; `settings.get_all()` reads all declared settings at once. In `on_resync`, read again what you show, since events may have been missed. Each gives back a function that stops it.
- **WebSocket & stream message reads:** Under `traffic:read`, `marasi.websocket` (`list`, `get`, `get_by_request`, `messages`, `message`, `on`) reads stored WebSocket connections and messages with `Uint8Array` payloads (`messages` accepts `query`/`q`, `direction: "client" | "server"`, `cursor`, `limit`, and `payload_prefix`; live `message` events may be prefix-capped with `payload_size` and `payload_truncated`). `marasi.streams` (`messages`, `message`, `on`) reads stored messages of streamed pairs (gRPC, gRPC-Web, Connect, SSE, NDJSON), with `message(pair_id, message_id, { form? })` returning decoded `text` and `form` (`"named" | "protoscope" | null`) and live `message` events setting `payload: null` with `payload_truncated: true` when over 64 KiB.
- **Rig & project info and highlight labels:** Read-only `marasi.info` (`{ rig_id, package_id, rig_version, api_level, development, project_name }`) is populated before `ready()` resolves. `marasi.traffic.highlight_labels()` (`traffic:read`) returns the open project's highlight labels for numbers `1..8`.
- **Page commands, focus, & rail badges:** Register up to 32 page-scoped `⌘K` commands with `marasi.ui.set_commands([{ id, label, description?, group? }])` and listen with `marasi.ui.on_command(cb)` — they appear under this rig's heading in `⌘K` alongside *Reload* and *Manage*, and clear automatically when the interface closes. Actions and `notify` events may return `open = { type = "interface", focus = "<id>" }` (always scoped to this rig's own installation; extra keys and blank `focus` are ignored). Marasi App navigates to `/extension/<id>` and delivers `focus` to `marasi.ui.on_focus(cb)`, buffering the latest value until the interface subscribes on cold open. Update the rig's rail tile badge (and mobile More sheet tile) from JS via `marasi.ui.set_badge({ count?, dot?, tone? } | null)` or from Lua via `marasi:emit("badge", ...)`; omitting `tone` defaults to `"neutral"`, and `null`, `{}`, or `count: 0` with `dot` false clears it. Badges are live-only and clear automatically on project switch, disable, or uninstall.
- **Traffic sources:** `marasi.traffic.list` and `marasi.traffic.count` accept `exclude_source: ["armory", "launchpad", "rig"]` to filter out Armory, Launchpad, or rig/Workshop RequestBuilder traffic without skipping capture.
- **Copying, files, confirmations, pair picker, CyberChef, and links** work only straight after a click or key press. `ui.open_file` uses the platform's native picker (default 5 MiB cap, hard ceiling 20 MiB) and returns `{ name, data: Uint8Array } | null`. `ui.confirm` opens Marasi App's native confirmation modal prefixed with the rig's name. `ui.pick_pairs({ multiple?, query?, title? })` (`traffic:read`) opens Marasi App's native traffic picker and resolves to `PairSummary[] | null`. `ui.send_to_cyberchef(data, { name? })` (`ui:navigate`) sends bytes or text to a new CyberChef recipe and opens `/cyberchef` (rejecting with `unsupported` at phone widths). `ui.open` (`ui:navigate`) supports `pair`, `finding`, `test_case`, `launchpad`, `query`, `{ type: "rig_settings" }` (this rig's Rigging settings/keys), and `{ type: "messages", id }` (a pair's WebSocket/Stream Messages modal).
- **Formatting, editors, diffs, and pair view:** `marasi.ui.prettify(text, { kind })` delegates to Marasi App's off-thread prettify worker (`http-request`, `http-response`, `json`, `html`, `js`, `css`, `xml`, `lua`, capped at 2 MiB). Set `"editor": true` in `clients["marasi-app"]` to enable `marasi.ui.create_editor` (opt-in 24 px header bar with Prettify LRU + stale cancellation, `WRAP_LINE_LIMIT` amber indicator, `longStrings` folding, single-`setState` readonly swaps, HTTP/Raw/Hex forms, and `editor_prefs` sync), `marasi.ui.create_diff` (worker-backed `lineDiff` with unchanged-line folding capped at 2,000 changes, header bar, and `get_stats()`), and `marasi.ui.create_pair_view` (Ledger-style command strip, 32 px ↔ 224 px left/right rails, 24 px desktop pane headers, wide-touch overlay rails, unified mobile `drawerSwipe` stage, and `load_pair(pair_id)`).
- **Workbench layout, icons, native menus, & virtualized tables:** The base SDK includes `marasi.ui.icon(name, { size? })` (41 curated Lucide icons via safe `createElementNS`), `marasi.ui.create_split(container, config)` (drag-resizable horizontal/vertical splits that auto-stack on compact widths), `marasi.ui.create_dock(container, config)` (44 px collapsed strip, drag-to-resize/snap-collapse on desktop, wide-touch push swipe, phone overlay + scrim + `data-dock-pick` + `on_back`, exposing `pull_handoff`), and `marasi.ui.create_pager(container, config)` (GPU-composited touch pager with `.m-tabs`, nested pager handoff, dock `pull_left`/`pull_right` handoff, and CodeMirror selection guard). `marasi.ui.show_menu(items, { anchor?, x?, y?, title?, subtitle? })` opens a viewport-clamped, keyboard-navigable (`↑`/`↓`/`Home`/`End`/`Enter`/`Escape`) context menu on desktop, or a slide-up bottom action sheet on phone (`compact`) screens with 44 px+ touch rows, optional item `description` sublines, swipe-down/backdrop dismissal, and automatic `on_back` dismissal on Android Back; opening a second menu cleanly resolves the first with `null`, and all text uses `textContent` (never `innerHTML`). `marasi.ui.create_virtual_table(container, config)` mounts a zero-dependency DOM-pooled `.m-table` built for thousands of rows and live traffic streams (`set_rows`, `append_rows(..., { stick_to_bottom })`, `prepend_rows(..., { preserve_scroll })`, `update_row(key, row)`), with sticky headers, resizable columns (persisting to an optional `column_store`), sortable headers, `row_highlight` (`1..8`), `row_class`, `.m-empty`, `role="grid"` keyboard & multi-select navigation, and `on_row_context` (desktop right-click / mobile long-press) designed to pair directly with `show_menu`.
- **`ui.theme`** has `mode` (`"light" | "dark"`), `text_scale`, `highlights`, `compact` (phone layout), `mobile` (true on iOS/Android even at tablet/unfolded widths), and `editor_prefs` (`wrap_mode`, `prettify_request`, `prettify_response`, `wrap_request`, `wrap_response`). The names the researcher gave the highlights aren't in it (use `marasi.traffic.highlight_labels()` with `traffic:read`).
- **Errors** that nothing catches, `console.error`, `console.warn` and `marasi.log` show in the rig's Logs tab, marked Interface.

## What lasts

An interface stays open, hidden, while the researcher is on another page. It starts afresh when they reload it, when a new version takes its place, when the project changes and when Marasi or the app restarts. Pick the storage layer that fits the data:

| Layer | Where it runs | Durability & limits | Use for |
|---|---|---|---|
| `marasi.store(name, initial, { persist: true })` | Interface only (not mirrored to `hooks.lua`) | Saved in the project as a `marasi.store` document; 300 ms debounced writes, last-write-wins, synced across clients. | UI preferences (active filter, selected tab, sort order). |
| `marasi.documents` / `marasi:documents()` | Interface and `routes.lua` (Routes VM only; unavailable in `hooks.lua`) | Durable project records with revisions (`if_match`) and attachments. | Shared rig configuration, rules, and structured records. |
| `marasi:state()` | `hooks.lua` and `routes.lua` (shared KV) | **Ephemeral** in-memory KV, capped at **1 MiB** serialized JSON and **1,024 keys**; wiped on reload, disable/enable, project switch, or restart. | Hot-path state and snapshots read by `hooks.lua`. |

```js
const view = marasi.store("view", { query: "" }, { persist: true });
await view.ready;
```

The store works with Svelte's `$view`. Await `view.ready` before mutating nested fields (`$view.query = …`), and watch `view.error` for read or save failures (`null` when healthy).

When `hooks.lua` needs persisted config or rules, save the source of truth in `marasi:documents()` via `routes.lua` and sync a compact snapshot into `marasi:state()` on startup/load and after every config write.

## What is left out, and why

An interface can come from anyone and shows captured data, so it runs in a sandbox and does only what the app lets it.

| Left out | Why | Instead |
|---|---|---|
| Network: `fetch`, remote scripts, pictures, fonts | Requests go through Marasi, which knows what may be reached. | Build everything into the HTML file, with pictures and fonts as `data:` addresses. For a request, use a route of yours with the `network` permission. |
| Opening a web address from code | Only the researcher opens the browser. | A plain link, which opens with a click |
| `localStorage`, cookies, IndexedDB | A sandboxed page has no storage of its own. | `marasi.store` or `documents` |
| Forms that submit, `alert`, `confirm`, new windows, frames, workers | The sandbox has none. | Handle clicks and Enter in fields; use `marasi.ui.confirm` for confirmations and `marasi.ui.prettify` for off-thread formatting. |
| `eval`, WebAssembly, `import()` of another file | Only the scripts in the file run. | |
| `secrets` | A key stays on Marasi's machine, out of the web page. | A route that uses it |
| `state`, `emit`, `request_builder` | They belong to the running Lua. | A route |
| Launches and scope changes | Marasi records which rig made them, which it can do only for its Lua. | A route |

Going to another page stops the interface.

This keeps an interface to what was approved, not your project's data inside it: a browser has ways out that no page policy closes. So the approval prompt says "Can send project data outside Marasi" for a rig with an interface and any permission that reads some, `network` or not. `network` is for your Lua code only.

Each interface runs apart from the app and from every other one. If yours stops answering, the app says so and offers Reload. Out of sight, it is stopped after half a minute, and no longer starts with the project until the researcher turns that on again.

The app's shortcuts work inside an interface and win over yours. A focused text field keeps the keys that edit text.

## On a phone

- **Room:** the app keeps the page clear of the status bar, the bottom bar, the home indicator and the keyboard, so use the whole page and add no `env(safe-area-inset-…)`. The page gets shorter while the keyboard is up, and the field in use stays in view.
- **Width & platform:** a phone is about 360 to 430 px wide. `marasi.ui.theme.compact` says when the app has its phone layout, `marasi.ui.theme.mobile` says when running on iOS/Android (even at tablet/unfolded widths), and `on_theme` fires whenever either changes (such as folding/unfolding).
- **Gestures & swipeable panes:** two fingers swiped down open the Marasi menu, with Reload and Manage. Prefer `marasi.ui.create_pager`, `marasi.ui.create_dock`, and `marasi.ui.create_pair_view` for native GPU-composited horizontal swiping with axis locking, dock/nested-pager handoff, and CodeMirror selection awareness; CSS-only `.m-pager` + `.m-pager-pane` remains available for simple non-editor layouts.
- **Android Back:** register a handler with `marasi.ui.on_back(() => boolean | Promise<boolean>)` when an inner detail view is open. Returning `true` keeps the researcher on the rig page; returning `false` (or timing out if unresponsive) lets Android Back leave the page. App modals, drawers, and the Marasi menu always close before `on_back` runs.
- **Without the SDK's styles,** take care of tap flashes and touch sizes yourself.

On Android, an interface needs a current Android System WebView.

On an iPhone or iPad, Rig interfaces are off until the researcher turns them on in Settings → Rigging.
