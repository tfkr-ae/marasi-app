# Marasi rig

A rig for Marasi, with a Rig interface in Marasi App. `README.md` says how to build and run it.

- `marasi.d.ts` is the whole API of the page (`window.marasi`). `marasi rig api [NAME]` is that of `routes.lua` (call Lua library functions and object methods with `:`, as in `marasi.strings:has_prefix(s, prefix)` and `marasi:traffic():list(...)`).
- In Lua, `require("mod")` loads `lib/mod.lua` (write `require("mod")`, never `require("lib.mod")`), empty `{}` serializes as JSON `[]` (return `marasi.empty_object()` for `{}`), and user-supplied `marasi.regex:compile(...)` or `marasi.encoding.json:decode(...)` calls should be wrapped in `pcall`.
- Use the classes and variables in `styles.md`, and prefer the SDK workbench primitives (`marasi.ui.icon`, `create_split`, `create_dock`, `create_pager`, `show_menu`, `create_virtual_table`, plus opt-in `"editor": true` `create_editor`, `create_diff`, and `create_pair_view`) over hand-rolled toolbars or scroll-snap hacks. Never write fixed colours: the page has a light and a dark mode.
- `src/main.js` mounts directly on `document.body` so `.m-page` (`height: 100%`) fills the viewport via `body { height: 100% }`. If you mount inside a wrapper `<div>` instead, give that wrapper `height: 100%`.
- This starter uses Svelte 5.63 runes (`$state`, `$state.raw`, `$derived`, `$effect`). To stay free of `svelte-check` deprecation warnings, prefer `class={[...]}` arrays over `class:foo={cond}` directives and compute values with `$derived` or helper functions instead of `{@const}`.
- `window.marasi` methods automatically unwrap plain-object and array `Proxy` values (such as Svelte 5 `$state(...)` proxies) when crossing the bridge. Browser `structuredClone(...)` still throws `DataCloneError` on `$state` proxies, so prefer `$state.raw` for immutable/replaced payloads or `$state.snapshot(value)` before calling `structuredClone(...)` locally.
- The page is one HTML file in a sandbox: no network, no storage, no forms, no dialogs, no other files. Use `marasi.call` for what only Lua can do, `marasi.store(..., { persist: true })` for UI preferences, and `marasi.documents` / `marasi:documents()` for durable shared data.
- A method needs its permission in `manifest.json`. Add only those the code uses.
- Traffic is untrusted: never put it into the page as HTML (`{@html}`, `innerHTML`).
- After a change, run `npm run check` and `npm run build`.
