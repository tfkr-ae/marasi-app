# The Extensions page

What is installed in the open project, and the Extension library: installing and approving, notifications, status, on/off switch, Overview, settings and API keys, Extension routes, logs and Uninstall. Paths are under `frontend/src/`, and names are functions, components and files, so search for them. Marasi's contract is `marasi extension api` and `GET /extensions/contract`.

## The store

`extensionsStore` (`stores/extensionsStore.js`) binds `createExtensionsStore.js` (logic, tested in `extensionsStore.test.js`) over `extensionsApi.js` (every route, tokens, and the mappers `toExtension`, `toDetails`, `toPackage`, `toLine`) to the service client. It is registered with `projectData` as `installedExtensions`.

What it exposes: `project` (`{path, token}`), `installed` (by name), `waiting` (those of `installed` that need approval), `removed` (removed extensions the project still lists, with saved data or without), `selected` (the picked one, else the first, with `manifest`, `index`, `settings` and `savedKeys` once read, and `saved` and `logs`, null until read) and `tab`. Details read of another package digest don't show: an old version's actions never go out with the new one's token.

- **Tokens.** Every read carries the Project token (`X-Marasi-Project-Token`, from `/service/status`), read together with the list, so the two always belong together. A list read that a newer one replaces waits for that one, so what is waiting is there once `load` ends, whoever else called meanwhile. Every write is a method of `extensionsApi.js`, taking `(link, tokens, …)`, and goes through `call(id, what, send, options)`, where `send(link, tokens)` calls it, or `change(…)` when the answer is an installation to show. Both add the Extension token while the extension has one, bind to the connection, and reject as `superseded` once the project or connection has changed. `id` is null for a call about no installed extension, such as an install. Its `onAnswer` option runs once the call is answered or refused, before a refusal's read, so a call can be timed. `callRoute(id, name, input, options)` calls an Extension route.
- **Binding.** `bind()` is the project and connection open now, `{ link, live() }`. Pass it as `at` for work that starts before the call, such as reading a picked file: the call then goes there or nowhere.
- **Place.** `place()` is the project and instance open now, for work that outlasts a reconnect, which ends a `bind()`. `left()` is "" or the code that says what changed (`project_changed`, `connection_changed`), and `run(work)` waits out a reconnect (`activeInstance` in `stores/activeConnection.js`), binds afresh and calls `work(at, again)` again when the connection was lost under it. So `work` must bear being sent twice: Marasi takes a `replace` with the installed digest as no change.
- **Installing.** `install({ bytes } or { packageId }, { reattachFrom, replace, awaitApproval, at })` installs a package file or the library's package. Marasi starts it at once only when its digest is approved on the instance machine, it has no saved data and `awaitApproval` is off; any other waits (`untrusted`), a replaced version stopped.
- **Approving.** `approve(id, digest, { settings })` names the version that was shown. With another one there it approves nothing and resolves to `{ approved: false, extension }`, that one to review.
- **Settings.** `saveSetting(id, key, value)` writes every value that differs from its default to the `marasi.settings` Document, over the revision that was read with the details (`settingsDocument`, read before them, so a change in between refuses the write). Leaving a value out resets it. Saves run one at a time. When another client saved first, it reads the details again and rejects as `revision_conflict`.
- **API keys.** `saveKey(id, key, value)` saves one on the instance machine, under the package. `savedKeys` holds the names of the saved ones, never a value, and is null when they couldn't be read. Saving a key publishes no event: it reads the details again itself, and another client sees it at its next read.
- **Refusals.** One that means the extension or project changed reads the extensions again, then rejects, so the next try goes to what is there. When the service has another project open, that read changes nothing: the project store loads it. `toastRefusal` (`lib/extensions/extensionText.js`) says any refusal in one phrase.
- **Order.** Events, answers and reads can cross. The service publishes in order, so an extension's newest event wins over a read or write already out when it came (`changes`).
- **Events.** `extension.added`, `.updated` and `.enabled` carry the whole summary. `extension.removed` doesn't say whether the saved data went, so it reads the list. `document.*` rereads the watched extension's settings and saved data, once for a burst. A library change publishes nothing: `extensionLibrary` reads both again after its writes.
- **Watching.** The selected extension's details, saved data and logs are read only while a page holds `watch()`. `details(id)` reads any other one afresh.
- **Logs.** Stored lines, then live `extension.log` ones, each once, at most the 500 Marasi keeps. Live lines are never replayed, so `extension.resync` and the client's own `stream.open` (each time the stream opens, a resume too) read them again.

`extensionNamesStore.js` stays apart: id to name for Compass and the Service log, keeping names of removed extensions.

## The approval prompt

`lib/extensions/approval.js` is the only way to it, and no event opens it, so what another client installs only shows as waiting and `push --watch` shows nothing:

- `startInstall(app, send)` runs an install or update started in this client. `send` resolves to the extension with its details, as `install` does. It selects the extension, then opens the prompt if it waits, or toasts what became of it. `app` is `{ store, modalStore, toastStore }`.
- `reviewExtension(app, id)` is Review, in the strip and in the toast.
- `installFile(app, read, place)` installs a package file, over an installed copy of the same package, in the `place` where the picker was opened. A reconnect there still installs it; once left, it installs nothing and says "Project changed" or "Connection changed". `addFileToLibrary` does the same. `addToProject(app, pkg)` installs from the library. Both need `app.library`, and go through `promptOverCopies`, then `startInstall`: an approved version with no saved data to restore starts without asking.
- `replaceFromLibrary(app, packageId)` always asks (`awaitApproval`).

A component gets `app` from `extensionsApp()` (`app.js`) as it starts.

`createApprovalPrompt(app, meta)` (`approvalPrompt.js`, tested in `extensionLibrary.test.js`) holds what the prompt shows and does. `ApprovalModal.svelte`, registered as `ApproveExtension`, only draws it, one `Section` for each thing to review.

- **Approve** saves the API keys typed, reads the extension again, then approves the digest that was shown with `reviewedSettings`: the values that differ from their default, and any the project had saved that were reset. Untouched defaults aren't sent, since saving them would make them saved data. If the version or a saved setting changed since it was shown, nothing is approved: the prompt shows it under "Extension changed" or "Settings changed" and asks again.
- **Not now**, X, Escape and a click on the backdrop leave the extension waiting. None works while an approval is under way. If the install behind it fails, the prompt stays with its choice; Not now tries again, and X or Escape then closes it.
- A reconnect to the same project keeps the prompt and what was typed, and each step takes the tokens there are by then. An approval cut off by one ends as "Connection lost", since it may have gone through; the prompt then follows the extensions as they are read: approved closes it with its toast, and a copy its install made is the one it goes on with.
- It closes by itself once its extension no longer waits, or its project or instance is left, never while an approval is under way. Taken away some other way (`leave`), it approves nothing. Skeleton draws the modal again when another opens over it, so the prompt is kept in `meta.prompt`, and `openPrompt` waits out a modal that is still fading (`modalClosed`).

### Removed copies

Marasi gives a removed copy's saved data back only as it installs (`reattach_from`, never with `replace`). So when removed copies of a package that isn't installed left saved data, `promptOverCopies` opens the prompt with nothing installed: `meta.ext` is the package with a null id, `meta.copies` the ones to choose from (`SavedDataChoice.svelte`), `meta.from` what `install` takes, and `meta.place` where. A library package and a file share all of it. `extensionLibrary.packageOf(bytes)` says which package a file is (`POST /extensions/validate`), asked only when the project has removed copies.

Approve and Not now both install what was picked, with the chosen copy's saved data or fresh, and with `awaitApproval`, so nothing starts before it was reviewed, even when its digest was approved before.

`waiting.js` words the rail badge and the toast. `takeWaiting()` hands over what waited when the project was opened, once per opening; `+layout.svelte` toasts it with Review.

## The library

`extensionLibrary` (`stores/extensionLibraryStore.js`, logic in `createExtensionLibrary.js`, tested with the prompt's flow in `extensionLibrary.test.js`) works through the extensions store's calls. It exposes `packages` (`toPackage`), `selected`, and `copies`: the removed copies that left saved data, each with `saved`. One without is in the extensions store's `removed` only. It reads while a page holds `watch()`, and again when the Library segment opens. `extensionsStore.place` says which segment shows; selecting an installed extension goes back to This project. `deleteSaved(id)` refuses a copy that was restored since, because Marasi's route would uninstall it. `toLibrary.js` saves a picked file or the project's copy, and toasts it.

## The page

`routes/extensions/+page.svelte` puts `lib/extensions/` together:

- `ExtensionsDock.svelte`: the This project and Library segments, their rows (`DockRow.svelte`, with the status as a word beside its dot), the removed copies' saved data (`SavedDataRow.svelte`), the search and + (Install from file, or Add file to library, which only saves it; `pickFile.js` keeps the file input on the body, since a full load remounts the page under an open picker; no `accept` on a phone, whose picker doesn't know `.marasi-ext`), in the shared Dock (`extensions_dock` in `lib/workspaceLayout.js`).
- `ExtensionHeader.svelte`: status, switch, Add to library while the library has no copy of the package, and Uninstall. An extension that waits for approval has no switch. `TitleBar.svelte` lays it out, and `LibraryPackage.svelte`'s header.
- `SaveSwitch.svelte`: any switch on the page. It saves as it is turned, toasts a refusal and turns back. `LogLevel.svelte` is a log line's level as a coloured word.
- `StateStrip.svelte`: one strip per `stripsOf(ext)` (`extensionText.js`). The page passes the buttons as `actions`, by the strip's key (`approval`, `error`, `keys`, `library`): `{ approval: [{ label, onClick, primary, disabled }] }`.
- `LibraryPackage.svelte`: the selected library package, with Add to project (or Open in project) and Remove from library, over `OverviewTab` with `panes` of its own.
- `tabs.js`: `TABS`, one component each, given `ext`. `phone: true` shows a tab at phone width only.
- `RoutesTab.svelte`: calls an Extension route, with the JSON input and the result side by side (`PaneTabs` at phone width). `extensionRoutes` (`stores/extensionRoutesStore.js`, logic in `createExtensionRoutes.js`, tested in `extensionRoutes.test.js`) keeps the picked route and each route's input and last result until the project closes. Its editors are `MessageEditor`, which reports an edit at once: `svelte-codemirror-editor` waits 300 ms, so Call would send older text.
- `OverviewTab.svelte`: `panes` lists each pane's section components (`sections/`, drawn with `Section.svelte`, given `ext`). A container query makes one, two or three columns by the room beside the dock.
- `settings.js`: what an extension declares and what of it is saved, missing or changed.
- `SettingsForm.svelte`: draws `declared` at `values` and hands each change to `onChange`; it stores nothing. With `saved`, the values that came with the project are marked. `KeyField.svelte` is one API key, and `FieldRow.svelte` lays out both. `sections/SettingsSection.svelte` binds them to the store.
- `SettingsTab.svelte`: `SETTINGS_SECTIONS` (settings and notifications), which are the Overview's `main` pane, and on a phone this tab instead.
- `UninstallModal.svelte`, registered as `UninstallExtension` with `meta.ext`: Keep saved data (the default) or Delete, asked only when there is some.
- `PermissionList.svelte`: permissions in plain language, and "Can send project data outside Marasi" (`exfiltrates`). With `replaced`, the new ones come first, marked (`permissionRows`).
- `sections/ActionsSection.svelte`: the extension's actions. A project action has Run; any other names its menu.

⌘S searches and ⌘\ toggles the sidebar (the `extensions` context); ↑ and ↓ move the selection, and focus with it when it is on a row.

## Extension actions

- **What is on offer.** `extensionActions` (`stores/extensionActionsStore.js`, logic in `createExtensionActions.js`) follows the extensions store and reads each running extension's manifest once per package digest, so a menu reads nothing as it opens. A new digest hides the old actions until its manifest is read.
- **Menus.** `extensionItems(extensions, type, { count, off })` (`lib/extensions/actionItems.js`) gives the Extensions item with a heading per extension, nothing when no extension acts on `type`, and off with the reason above `MAX_ITEMS`. It is in `menuFor` (`ledger/rowMenu.js`), `entryMenuFor` and `launchpadMenuFor`, `armoryMenuFor`, `pairMenuFor` (a Logbook linked request) and `checkpointMenuFor` (off for a held request, which isn't stored yet: `pairOfItem`). The editors' right-click menu shows the same items (`pairEditorMenu.js`). Findings and test cases have `logbook/RecordMenu.svelte`. Project actions are in ⌘K (`GlobalMenu.svelte`) and the Overview. In ⌘K and toasts, `shortName` cuts a long extension name so that what follows it shows. A new pair menu adds `extensionItems` and runs `{ type: "extension" }` with `runExtensionAction`.
- **Running.** `runExtensionAction(chosen, selection, { toastStore, modalStore })` (`lib/extensions/actions.js`, logic in `runAction.js`) reads a query selection's ids (`stores/selectionIds.js`), asks for a `confirm` action, and refuses when the project or the package changed since the choice. An extension picks its own error codes, `not_found` included, but always gives a message, so a refusal with one shows it (`ownRefusal`, in the Routes tab too, with its code); only `project_changed` and `extension_changed` are always Marasi's, which `refusal` words.
- **The result.** On the page it started from, with no modal open, it goes to `open`. Once the researcher has left, even while the selection was read, a toast says it is still running, and the result is a toast with Show, even after coming back. That toast closes when its project is left.
- **`open`.** `toResult(value)` (`openTarget.js`) reads `{ message, open }` and drops anything but the five targets. `followerFor(toastStore)` (`actions.js`) gives `follow(open)`, which goes there or says "Pair not found". Tests: `runAction.test.js`.

## Notifications

`extensionNotifications` (`stores/extensionNotificationsStore.js`, logic in `createExtensionNotifications.js`, tested in `extensionNotifications.test.js`) follows `extension.event` and shows each `notify` as a toast; it never goes anywhere by itself. Its value is the set of muted extensions, by installation id.

- **Bursts.** An extension has at most one toast. A newer notification replaces it, at most every `NEXT_TOAST_MS`, and says how many it stands for besides (`+12`). Its Show goes to the newest one's `open`.
- **Muting.** One Client setting per extension, `extension.muted.<id>`, set with `setMuted` from `sections/NotificationsSection.svelte`, through the extensions store's `call` so that it carries the Project token (other Client settings carry none). Marasi publishes no event for Client settings, so another client's mute shows after a resync. Notifications wait until the settings are read.
- **Where they show.** `+layout.svelte` gives it the toast store with `showOn`, once the app has started. A project switch closes its toasts, whose Show would go to the last project.

Highlights that hooks set come with the traffic events: see "Live traffic" in `ledger.md`.
