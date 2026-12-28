# The Extensions page

What is installed in the open project: installing and approving, status, on/off switch, Overview, settings and API keys, Extension routes, logs and Uninstall. Paths are under `frontend/src/`, and names are functions, components and files, so search for them. Marasi's contract is `marasi extension api` and `GET /extensions/contract`.

## The store

`extensionsStore` (`stores/extensionsStore.js`) binds `createExtensionsStore.js` (logic, tested in `extensionsStore.test.js`) over `extensionsApi.js` (routes, tokens, and the mappers `toExtension`, `toDetails`, `toLine`) to the service client. It is registered with `projectData` as `installedExtensions`.

What it exposes: `installed` (by name), `waiting` (those of `installed` that need approval), `kept` (removed extensions whose data the project keeps, perhaps none), `selected` (the picked one, else the first, with `manifest`, `index`, `settings`, `importedData` and `savedKeys` once read), `tab`, `saved` and `logs` (null until read).

- **Tokens.** Every read carries the Project token (`X-Marasi-Project-Token`, from `/service/status`), read together with the list, so the two always belong together. Every write goes through `call(id, method, path, options)`, or `change(…)` when the answer is an installation to show. Both add the Extension token while the extension has one, bind to the connection, and reject as `superseded` once the project or connection has changed. `id` is null for a call about no installed extension, such as an install. Its `onAnswer` option runs once the call is answered or refused, before a refusal's read, so a call can be timed.
- **Installing.** `install(bytes)` uploads a package file with `replace`, so a file of an installed package updates it. Marasi starts it at once only when its digest is approved on the instance machine and it has no saved data; any other waits (`untrusted`), its old version stopped.
- **Approving.** `approve(id, digest, { settings })` names the version that was shown. With another one there it approves nothing and resolves to `{ approved: false, extension }`, that one to review.
- **Settings.** `saveSetting(id, key, value)` writes every value that differs from its default to the `marasi.settings` Document, over the revision that was read with the details (`settingsDocument`, read before them, so a change in between refuses the write). Leaving a value out resets it. Saves run one at a time. When another client saved first, it reads the details again and rejects as `revision_conflict`.
- **API keys.** `saveKey(id, key, value)` saves one on the instance machine, under the package. `savedKeys` holds the names of the saved ones, never a value, and is null when they couldn't be read. Saving a key publishes no event: another client sees it at its next read.
- **Refusals.** One that means the extension or project changed (`isStale`) reads the extensions again, then rejects, so the next try goes to what is there. When the service has another project open, that read changes nothing: the project store loads it. `toastRefusal` (`lib/extensions/extensionText.js`) says any refusal in one phrase.
- **Order.** Events, answers and reads can cross. The service publishes in order, so an extension's newest event wins over a read or write already out when it came (`changes`).
- **Events.** `extension.added`, `.updated` and `.enabled` carry the whole summary. `extension.removed` doesn't say whether the saved data went, so it reads the list. `document.*` rereads the watched extension's settings and saved data, once for a burst. A library change publishes nothing: call `reload()`.
- **Watching.** The selected extension's details, saved data and logs are read only while a page holds `watch()`. `details(id)` reads any other one afresh.
- **Logs.** Stored lines, then live `extension.log` ones, each once, at most the 500 Marasi keeps. Live lines are never replayed, so `extension.resync` and the client's own `stream.open` (each time the stream opens, a resume too) read them again.

`extensionNamesStore.js` stays apart: id to name for Compass and the Service log, keeping names of removed extensions.

## The approval prompt

`lib/extensions/approval.js` is the only way to it, and no event opens it, so what another client installs only shows as waiting and `push --watch` shows nothing:

- `startInstall(app, send)` runs an install or update started in this client. `send` resolves to the extension with its details, as `install` and `change(…)` do. It selects the extension, then opens the prompt if it waits, or toasts what became of it. `app` is `{ store, modalStore, toastStore }`.
- `reviewExtension(app, id)` is Review, in the strip and in the toast.

`ApprovalModal.svelte`, registered as `ApproveExtension` with `meta.ext`, draws one `Section` for each thing to review, in its scrolling body, and calls `approve`. Its settings form and missing API keys are built again whenever `ext` is replaced. It saves the keys typed there first, then sends `reviewedSettings` with the approval: the values that differ from their default, and any the project had saved that were reset. Any way of closing it is Not now. It closes by itself once its extension no longer waits. If the version changed, it shows the new one under "Extension changed".

`waiting.js` words the rail badge and the toast. `takeWaiting()` hands over what waited when the project was opened, once per opening; `+layout.svelte` toasts it with Review.

## The page

`routes/extensions/+page.svelte` puts `lib/extensions/` together:

- `ExtensionsDock.svelte`: the rows, the search and + (Install from file, a hidden file input; no `accept` on a phone, whose picker doesn't know `.marasi-ext`), in the shared Dock (`extensions_dock` in `lib/workspaceLayout.js`).
- `ExtensionHeader.svelte`: name, version, package, status, switch and Uninstall. An extension that waits for approval has no switch.
- `StateStrip.svelte`: one strip per `stripsOf(ext)` (`extensionText.js`). The page passes the buttons as `actions`, by the strip's key (`approval`, `error`, `keys`): `{ approval: [{ label, onClick, primary, disabled }] }`.
- `tabs.js`: `TABS`, one component each, given `ext`. `phone: true` shows a tab at phone width only.
- `RoutesTab.svelte`: calls an Extension route, with the JSON input and the result side by side (`PaneTabs` at phone width). `extensionRoutes` (`stores/extensionRoutesStore.js`, logic in `createExtensionRoutes.js`, tested in `extensionRoutes.test.js`) keeps the picked route and each route's input and last result until the project closes. Its editors are `MessageEditor`, which reports an edit at once: `svelte-codemirror-editor` waits 300 ms, so Call would send older text.
- `OverviewTab.svelte`: `PANES` lists each pane's section components (`sections/`, drawn with `Section.svelte`, given `ext`). A container query makes one, two or three columns by the room beside the dock.
- `settings.js`: what an extension declares and what of it is saved, missing or changed.
- `SettingsForm.svelte`: draws `declared` at `values` and hands each change to `onChange`; it stores nothing. With `saved`, the values that came with the project are marked. `KeyField.svelte` is one API key, and `FieldRow.svelte` lays out both. `sections/SettingsSection.svelte` binds them to the store.
- `SettingsTab.svelte`: `SETTINGS_SECTIONS`, which are the Overview's `main` pane, and on a phone this tab instead.
- `UninstallModal.svelte`, registered as `UninstallExtension` with `meta.ext`: Keep saved data (the default) or Delete, asked only when there is some.
- `PermissionList.svelte`: permissions in plain language, and "Can send project data outside Marasi" (`exfiltrates`). With `replaced`, the new ones come first, marked (`permissionRows`).

⌘S searches and ⌘\ toggles the sidebar (the `extensions` context); ↑ and ↓ move the selection.
