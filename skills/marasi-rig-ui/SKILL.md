---
name: marasi-rig-ui
description: Build a Marasi App Rig interface (custom HTML/CSS/JS GUI page for a Marasi rig, extension, or plugin). Use when authoring, styling, debugging, or bundling a Rig interface (`clients["marasi-app"]`), calling `window.marasi`, styling with `.m-*` classes, declaring permissions, or building a single-file Vite/Svelte UI. For Lua hooks, routes, or the `marasi` CLI, use `marasi skill`.
---

# Marasi Rig UI

A **Rig interface** is a single self-contained HTML file that a Marasi rig brings to Marasi App as a rail page (and previews live in **Workshop → Rigs**). It runs in a sandboxed view and talks to the open project only through `window.marasi`.

For Lua authoring (`hooks.lua`, `routes.lua`, colon-call `marasi.*` APIs like `marasi.strings:has_prefix(...)` and `req:headers():get(...)`) or CLI commands (`marasi rig ...`, `marasi workshop ...`), run `marasi skill` and `marasi rig api`.

## References

- [`references/guide.md`](references/guide.md) — full manifest schema, permission matrix, state persistence, sandbox table, and phone layout behavior. Read before changing manifest fields, permissions, `background`, or mobile behavior.
- [`references/styles.md`](references/styles.md) — every `.m-*` class, `--m-*` CSS variable, and keyboard/ARIA pattern for tabs, segments, and grids. Read before styling or writing custom CSS.
- [`references/marasi.d.ts`](references/marasi.d.ts) — complete TypeScript definitions for `window.marasi`. Read before calling SDK methods or reading event payloads.
- [`references/starter/`](references/starter/) — ready-to-copy Vite + Svelte single-file Rig template (`manifest.json`, `routes.lua`, `vite.config.js`, `src/App.svelte`). Copy when scaffolding a new Rig interface.

## Workflow

1. **Scaffold the rig.** Copy [`references/starter/`](references/starter/) for a bundled UI, or author a single HTML asset directly in **Workshop → Rigs** for a small interface. Declare `clients["marasi-app"]` in `manifest.json`:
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
   Keep `ui` under `assets/`, `sdk: 1`, and `rail.label` to a short word (at most 20 characters shown). `rail.icon` is a Lucide icon name supported by the app (unknown names fall back to `puzzle`; see [`references/guide.md`](references/guide.md) for the full list).
2. **Declare minimal permissions.** List only the `permissions` in `manifest.json` that Lua or the interface calls. The researcher reviews every permission on approval, and adding one requires re-approval.
3. **Implement with `window.marasi` and `.m-*` classes.** Follow the sandbox, SDK, and theme rules below.
4. **Verify and ship.** Run `npm run check && npm run build` and confirm `assets/web/index.html` is the sole built file with no external `<script src>`, `<link href>`, or `<img src>` references. Exercise the interface live via `npm run dev` + `marasi rig push --watch`, MCP `rig_install({ dir, replace: true, approve: true, project_token })`, or **Workshop → Rigs**; inspect the rig's **Logs** tab for `Interface` errors, and pack with `marasi rig pack` (`.marasi-rig`).

## Sandbox and CSP

Rig interfaces render untrusted traffic and run inside a double-sandboxed web view/frame with a strict CSP:

- **One self-contained HTML file.** Network calls (`fetch`, remote scripts, images, fonts) are blocked. Inline all JS and CSS, and embed images or fonts as `data:` URIs.
- **Delegate privileged work to Lua.** Secrets (`marasi:secrets()`), outbound HTTP (`network` permission), launches, scope mutations, `state`, `emit`, and `request_builder` stay on the Marasi instance. Expose them via `routes.lua` and call them with `marasi.call(route, input)`.
- **No browser storage, forms, dialogs, or workers.** `localStorage`, cookies, IndexedDB, form submission, `alert`/`confirm`, popups, subframes, workers, `eval`, WebAssembly, and dynamic external `import()` are disabled. Persist state with `marasi.store` or `marasi.documents`, handle clicks and `Enter` in inputs instead of form submits, use `marasi.ui.confirm` for native confirmations, `marasi.ui.prettify` for off-thread formatting, and plain `<a href="https://...">` links for external URLs (opened only on user click).
- **Escape captured traffic.** Traffic is untrusted: render it as text, never through `{@html}` or `innerHTML`.
- **Navigation and hangs.** Navigating the frame stops the interface. App shortcuts win over page shortcuts (focused text fields keep text-editing keys). An unresponsive interface is flagged on screen and stopped after ~30 s when hidden.

## `window.marasi` SDK

Marasi App injects `window.marasi` before your HTML runs — import nothing, and keep `marasi.d.ts` in your project for type checking.

- **Lua-aligned shapes.** Method names, option fields, and responses match `marasi rig api`, using `null` for Lua `nil`, `Uint8Array` for raw bytes, and arrays for multi-return calls (`const [inScope, ruleId] = await marasi.scope.check(url)`).
- **Calling `routes.lua`.** `await marasi.call("hosts", { limit: 10 })` runs a route handler. Empty Lua tables `{}` serialize as JSON `[]`; return `marasi.empty_object()` from Lua when a field must be `{}`.
- **Reactive `Proxy` values (Svelte 5 `$state`).** `window.marasi` methods automatically unwrap plain-object and array `Proxy` wrappers (such as Svelte 5 `$state(...)` values) when crossing the bridge. Browser `structuredClone(...)` still throws `DataCloneError` on `$state` proxies, so prefer `$state.raw` for immutable/replaced payloads or `$state.snapshot(value)` before calling `structuredClone(...)` locally.
- **Lua modules and untrusted input.** `require("mod")` loads `lib/mod.lua` (write `require("mod")`, never `require("lib.mod")`). Wrap user-supplied `marasi.regex:compile(...)` and `marasi.encoding.json:decode(...)` calls in `pcall` inside `hooks.lua` and `routes.lua` so bad input never aborts a hook or route.
- **Errors.** Refused calls reject with `Marasi.SDKError` carrying `.code` (`permission_denied`, `invalid_argument`, `not_found`, or custom codes from `marasi:error(code, message)`).
- **State, persistence, and events.**
  - `marasi.store(name, initial, { persist: true })` is for **UI preferences**: a Svelte-compatible store (`$store`) saved to the project with 300 ms debounced writes, last-write-wins, and not mirrored to `hooks.lua` (await `store.ready` before mutating nested fields and watch `store.error`).
  - `marasi.documents` / `marasi:documents()` (Routes VM only) is for **durable shared config and records**.
  - `marasi:state()` is an **ephemeral shared KV** between `hooks.lua` and `routes.lua` (capped at 1 MiB total serialized JSON / 1,024 keys; wiped on rig reload, disable/enable, project switch, or restart). Persist config in `marasi:documents()` from `routes.lua` and sync a compact snapshot into `marasi:state()` for `hooks.lua`.
  - `marasi:emit(event, payload)` pushes live-only events to `marasi.on` (capped at 64 KiB encoded JSON per event). Reserved events: `notify` (`{ message, open? }`) and `badge` (`{ count?, dot?, tone? }`, clearing on `{}` or `count == 0` with `dot` false). Also listen with `marasi.traffic.on`, `marasi.websocket.on` (`message`, `opened`, `closed`), `marasi.streams.on` (`message`), `marasi.documents.on`, `marasi.logbook.on`, `marasi.launchpad.on`, and `marasi.settings.on_change`, read all declared settings with `marasi.settings.get_all()`, and re-read displayed state in `marasi.on_resync` (each returns an unsubscribe function).
- **Rig & project info and highlight labels.** Read-only `marasi.info` (`{ rig_id, package_id, rig_version, api_level, development, project_name }`) is populated before `ready()` resolves. Read the open project's custom highlight names for `1..8` via `marasi.traffic.highlight_labels()` (`traffic:read`).
- **Opening the rig's own interface, page commands, & rail badges.** Rig actions and `notify` events can return `open = { type = "interface", focus = "<id>" }` to open this rig's own page and deliver `focus` to `marasi.ui.on_focus(cb)` (buffering the latest value on cold open until subscribed). Register page-scoped `⌘K` commands with `marasi.ui.set_commands(commands)` (up to 32) and handle them with `marasi.ui.on_command(cb)` — they appear under this rig's section in `⌘K` alongside *Reload* and *Manage* and clear on close. Update or clear the rig's rail tile badge (and mobile More sheet tile) live from JS with `marasi.ui.set_badge({ count?, dot?, tone? } | null)` or from Lua with `marasi:emit("badge", ...)`.
- **WebSocket & stream reads.** Under `traffic:read`, read stored WebSocket connections/messages with `marasi.websocket` (`list`, `get`, `get_by_request`, `messages`, `message`, `on`) and stored streamed-pair messages (gRPC, gRPC-Web, Connect, SSE, NDJSON) with `marasi.streams` (`messages`, `message`, `on`), with payloads decoded to `Uint8Array` (live `websocket.on("message")` events may carry `payload_size` / `payload_truncated` when prefix-capped; live `streams.on("message")` events carry `payload_truncated` with `payload: null` over 64 KiB — fetch the full message via `websocket.message` or `streams.message`).
- **Traffic source filtering.** Pass `exclude_source: ["armory", "launchpad", "rig"]` to `marasi.traffic.list` / `count` to omit replayed/rig-sent pairs while keeping them stored in the project.
- **User activation & workbench handoffs.** `marasi.ui.copy`, `marasi.ui.save_file`, `marasi.ui.open_file`, `marasi.ui.confirm`, `marasi.ui.pick_pairs` (native traffic picker, `traffic:read`), `marasi.ui.send_to_cyberchef` (`ui:navigate`, rejects with `unsupported` at phone widths), and external link clicks work only immediately after a user click or key press. `marasi.ui.open` (`ui:navigate`) opens `pair`, `finding`, `test_case`, `launchpad`, `query`, `rig_settings` (this rig's Rigging settings/keys), and `messages` (a pair's WebSocket/Stream Messages modal).
- **Formatting, editors, diffs, and pair view.** `marasi.ui.prettify(text, { kind })` formats HTTP messages and JSON/HTML/JS/CSS/XML/Lua off-thread. Opt in with `"editor": true` under `clients["marasi-app"]` to use `marasi.ui.create_editor` (native 24 px header bar with Prettify LRU, `WRAP_LINE_LIMIT` amber dot, `longStrings` folding, single-`setState` readonly swaps, HTTP/Raw/Hex forms), `marasi.ui.create_diff` (worker-backed `lineDiff` with header bar and `get_stats()`), and `marasi.ui.create_pair_view` (Ledger-style command strip, 32 px ↔ 224 px left/right rails, 24 px desktop pane bars, wide-touch overlay rails, unified mobile `drawerSwipe` stage, and `load_pair`).
- **Workbench layout, icons, menus, and virtualized tables.** Build native workbench layouts in the base SDK (`styles: true`, zero CodeMirror bytes) with `marasi.ui.icon(name, { size? })` (41 curated Lucide icons), `marasi.ui.create_split` (drag-resizable horizontal/vertical splits with compact stacking), `marasi.ui.create_dock` (44 px collapsed strip, drag-to-resize/snap-collapse, wide-touch push swipe, phone overlay + scrim + `data-dock-pick` + `on_back`, `pull_handoff`), and `marasi.ui.create_pager` (GPU-composited touch pager with tab bar, nested pager handoff, dock `pull_left`/`pull_right` handoff, and CodeMirror selection guard). Call `await marasi.ui.show_menu(items, { anchor?, x?, y?, title?, subtitle? })` for a viewport-clamped, keyboard-navigable desktop menu or a swipe-to-dismiss mobile bottom action sheet (automatically hooked into `on_back` on phones; all text rendered via `textContent`). Use `marasi.ui.create_virtual_table(container, { columns, row_key, ... })` for large or live-streaming tables (5,000–50,000+ rows): fixed-height DOM row pooling, sticky headers, resizable/sortable columns, `append_rows`/`prepend_rows`/`update_row` without scroll jumps, keyboard & multi-select navigation, and `on_row_context` (right-click on desktop, long-press on mobile) ready to feed straight into `show_menu`.
- **Mobile navigation.** Use `marasi.ui.on_back` to step back from inner detail views on Android Back, and `marasi.ui.create_pager` / `create_dock` / `create_pair_view` (or CSS-only `.m-pager` + `.m-pager-pane`) for swipeable mobile panes.
- **Logging.** Uncaught errors, `console.error`, `console.warn`, and `marasi.log(msg, level)` appear in the rig's **Logs** tab marked `Interface`.

## Permissions and approval

Lua and the interface share `manifest.json`'s `permissions`:

| Permission | Enables on `window.marasi` |
|---|---|
| None | `ready`, `call`, `on`, `on_resync`, `log`, `store`, `info`, `settings`, `documents`, `ui` (except `ui.open`, `ui.pick_pairs`, `ui.send_to_cyberchef`) |
| `ui:navigate` | `ui.open`, `ui.send_to_cyberchef` |
| `traffic:read` / `traffic:write` | `traffic` reads, `traffic.highlight_labels`, `traffic.on`, `websocket` (`list`, `get`, `get_by_request`, `messages`, `message`, `on`), `streams` (`messages`, `message`, `on`), `ui.pick_pairs` / highlight, metadata, note writes |
| `logbook:read` / `logbook:write` | `logbook` reads & `logbook.on` / creates, updates, deletes, links, artifacts |
| `launchpad:read` / `launchpad:write` | `launchpad` reads & `launchpad.on` / creates, updates, deletes, links, moves |
| `scope:read` | `scope` (`rules`, `check`, `default_policy`, `enabled`) |
| `waypoints:read` / `waypoints:write` | `waypoints` (`list`, `text`, `resolve`) / `add`, `update`, `remove`, `set_text` |

Each device approves a Rig interface separately by the SHA-256 of its HTML, so CLI approval (`marasi rig approve`) or MCP `rig_install(..., approve: true)` still prompts on first open in Marasi App. Both `marasi rig push --watch` and MCP `rig_install({ dir, replace: true, approve: true, project_token })` mark builds as development so subsequent reloads run without re-prompting while permissions stay within the package's last approval. `background: true` starts the interface hidden on project open once approved with background consent (toggled per device on **Rigging**). On iOS, Rig interfaces require enabling Settings → Rigging → Rig interfaces.

## Styling and mobile

- With `styles: true` (default), Marasi injects `.m-*` classes (`m-page`, `m-toolbar`, `m-panes`, `m-pane`, `m-splitter-h`, `m-splitter-v`, `m-pager`, `m-pager-pane`, `m-card`, `m-chip`, `m-empty`, `m-kbd`, `m-table`, `m-btn`, `m-btn-sm`, `m-input`, `m-input-sm`, `m-select-sm`, `m-badge-*`, `m-method-*`, `m-status-*`, `m-highlight-1..8`) and `--m-*` variables (including `--m-diff-*`) inside `@layer marasi`, so your own rules override cleanly.
- Style exclusively with `--m-*` variables (`--m-page`, `--m-panel`, `--m-line`, `--m-text`, etc.) so both light and dark modes (`data-m-theme`) stay legible. Read `marasi.ui.theme` (`mode`, `text_scale`, `highlights`, `compact`, `mobile`, `editor_prefs`) and subscribe via `marasi.ui.on_theme`.
- On phones (~360–430 px wide), Marasi already clears status bars, bottom bars, home indicators, and the keyboard — fill the viewport without `env(safe-area-inset-*)`. Give one table column `m-fill` and constrain wide columns with `max-width` so tables never overflow horizontally; switch layouts when `marasi.ui.theme.compact` is `true`.

## Vite single-file build

Bundle with `vite-plugin-singlefile` targeting `assets/web`:

```js
export default defineConfig({
  plugins: [svelte(), viteSingleFile()],
  build: {
    outDir: "assets/web",
    emptyOutDir: false, // keeps assets/web/index.html present while `push --watch` reads it
    modulePreload: false,
  },
});
```

Keep `src/`, `node_modules/`, and build config out of the packed `.marasi-rig` archive. During development, run `npm run dev` (`vite build --watch`) alongside `marasi rig push --watch` to hot-reload every save into the open project.
