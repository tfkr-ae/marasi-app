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
| `rail` | The tile's `label` and `icon`. The rig's name and a puzzle piece by default. Keep the label to a word: at most 20 characters show, and the app adds the rig's name where there is room. |

`icon` is the name of a [Lucide](https://lucide.dev/icons) icon. The app has those listed in [`icons.js`](../../../frontend/src/lib/extensions/interface/icons.js).

A mistake in the entry shows on the Rigging page. The rig's Lua runs all the same.

## Permissions

The interface and the Lua share the `permissions` of the manifest. Ask only for what you use: the researcher sees each one, and a new version that adds one asks again.

| Permission | What it opens |
|---|---|
| None | `ready`, `call`, `on`, `on_resync`, `log`, `store`, `settings`, `documents`, and `ui` but for `ui.open` |
| `ui:navigate` | `ui.open` |
| `traffic:read` | `traffic`: `list`, `get`, `count`, `get_metadata`, `get_note`, `on` |
| `traffic:write` | `traffic`: `set_highlight`, `set_metadata`, `set_note` |
| `logbook:read` | `logbook`: `list_…`, `get_…` |
| `logbook:write` | The rest of `logbook` |
| `launchpad:read` | `launchpad`: `list`, `get` |
| `launchpad:write` | The rest of `launchpad` |
| `scope:read` | `scope` |
| `waypoints:read` | `waypoints`: `list`, `text`, `resolve` |
| `waypoints:write` | `waypoints`: `add`, `update`, `remove`, `set_text` |

A call without its permission is refused with the code `permission_denied`.

Each device also approves the interface itself, by its HTML. So one that was approved from the CLI asks once more when it is first opened.

## Working with the project

```js
try {
  const { items } = await marasi.traffic.list({ query: 'method = "POST"', limit: 50 });
} catch (err) {
  // err.code, such as "invalid_query"
}
```

- **Names are Lua's.** Arguments and results are those of `marasi rig api`, with `null` for `nil` and a `Uint8Array` for bytes. Where Lua gives two values there is an array: `const [in_scope, rule_id] = await marasi.scope.check(url)`.
- **Your own Lua** is one call away: `await marasi.call("hosts", { limit: 10 })` runs that route of `routes.lua`. In Lua, call library functions and object methods with `:` (such as `marasi.strings:has_prefix(s, prefix)` and `req:headers():get("Host")`). An error made with `marasi:error(code, message)` arrives with that `code`. An empty Lua table can arrive as `{}`, so use `Array.from(…)` where you expect a list.
- **Events:** `marasi.on` hears your own, sent with `marasi:emit`. `traffic.on` and `documents.on` hear Marasi's. In `on_resync`, read again what you show, since events may have been missed. Each gives back a function that stops it.
- **Copying, saving a file and links** work only straight after a click or key press.
- **`ui.theme`** has dark or light, the text size, the highlight colours and whether the app has its phone layout. The names the researcher gave the highlights aren't in it.
- **Errors** that nothing catches, `console.error`, `console.warn` and `marasi.log` show in the rig's Logs tab, marked Interface.

## What lasts

An interface stays open, hidden, while the researcher is on another page. It starts afresh when they reload it, when a new version takes its place, when the project changes and when Marasi or the app restarts. So keep what matters:

```js
const view = marasi.store("view", { query: "" }, { persist: true });
await view.ready;
```

The store works with Svelte's `$view`. With `persist` its value is kept in the project and is the same on every connected device; the last change wins. `view.error` is a store that says why it couldn't be read or saved, or null. For records, use `documents`.

## What is left out, and why

An interface can come from anyone and shows captured data, so it runs in a sandbox and does only what the app lets it.

| Left out | Why | Instead |
|---|---|---|
| Network: `fetch`, remote scripts, pictures, fonts | Requests go through Marasi, which knows what may be reached. | Build everything into the HTML file, with pictures and fonts as `data:` addresses. For a request, use a route of yours with the `network` permission. |
| Opening a web address from code | Only the researcher opens the browser. | A plain link, which opens with a click |
| `localStorage`, cookies, IndexedDB | A sandboxed page has no storage of its own. | `marasi.store` or `documents` |
| Forms that submit, `alert`, `confirm`, new windows, frames, workers | The sandbox has none. | Handle the click, and Enter in a field. |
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
- **Width:** a phone is about 360 to 430 px wide. `marasi.ui.theme.compact` says when the app has its phone layout, and `on_theme` when that changes, such as on a foldable.
- **Gestures:** two fingers swiped down open the Marasi menu, with Reload and Manage. The rest are yours.
- **Without the SDK's styles,** take care of tap flashes and touch sizes yourself.

On Android, an interface needs a current Android System WebView.

On an iPhone or iPad, Rig interfaces are off until the researcher turns them on in Settings → Rigging.
