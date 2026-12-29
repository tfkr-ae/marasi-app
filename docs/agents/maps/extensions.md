# The Extensions page

What is installed in the open project, and the Extension library: installing and approving, notifications, status, on/off switch, Overview, settings and API keys, Extension routes, logs and Uninstall. Then an extension's interface: its page, sandbox, bridge and SDK. Paths are under `frontend/src/`, and names are functions, components and files, so search for them. Marasi's contract is `marasi extension api` and `GET /extensions/contract`.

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
- **Files.** `asset(id, path)` reads one of an extension's own files, `path` as the manifest names it. Marasi serves them only while it is enabled.
- **Refusals.** One that means the extension or project changed reads the extensions again, then rejects, so the next try goes to what is there. When the service has another project open, that read changes nothing: the project store loads it. `toastRefusal` (`lib/extensions/extensionText.js`) says any refusal in one phrase.
- **Order.** Events, answers and reads can cross. The service publishes in order, so an extension's newest event wins over a read or write already out when it came (`changes`).
- **Events.** `extension.added`, `.updated` and `.enabled` carry the whole summary. `extension.removed` doesn't say whether the saved data went, so it reads the list. `document.*` rereads the watched extension's settings and saved data, once for a burst. A library change publishes nothing: `extensionLibrary` reads both again after its writes.
- **Watching.** The selected extension's details, saved data and logs are read only while a page holds `watch()`. `details(id)` reads any other one afresh.
- **Logs.** Stored lines, then live `extension.log` ones, each once, at most the 500 Marasi keeps. Live lines are never replayed, so `extension.resync` and the client's own `stream.open` (each time the stream opens, a resume too) read them again.

`extensionNamesStore.js` stays apart: id to name for Compass and the Service log, keeping names of removed extensions.

## The approval prompt

`lib/extensions/approval.js` is the only way to it, and no event opens it, so what another client installs only shows as waiting and `push --watch` shows nothing:

- `startInstall(app, send)` runs an install or update started in this client. `send` resolves to the extension with its details, as `install` does. It selects the extension, then opens the prompt if it waits, or toasts what became of it. `app` is `{ store, modalStore, toastStore, interfaces }`.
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
- `ExtensionHeader.svelte`: the Development badge (not on a phone, where the sidebar says it), status, switch, Open for an extension with an interface, Add to library while the library has no copy of the package, and Uninstall. An extension that waits for approval has no switch. `TitleBar.svelte` lays it out, and `LibraryPackage.svelte`'s header.
- `SaveSwitch.svelte`: any switch on the page. It saves as it is turned, toasts a refusal and turns back. `LogLevel.svelte` is a log line's level as a coloured word.
- `LogsTab.svelte`: Marasi's lines, with those the interface logged on this device (`interfaceLogs`), marked Interface.
- `StateStrip.svelte`: one strip per `stripsOf(ext)` (`extensionText.js`). The page passes the buttons as `actions`, by the strip's key: `approval`, `error`, `keys`, `held`, `interfaces-off` and `library` have some, and `interface`, for a bad entry in the manifest, has none. `{ approval: [{ label, onClick, primary, disabled }] }`.
- `LibraryPackage.svelte`: the selected library package, with Add to project (or Open in project) and Remove from library, over `OverviewTab` with `panes` of its own.
- `tabs.js`: `TABS`, one component each, given `ext`. `phone: true` shows a tab at phone width only.
- `RoutesTab.svelte`: calls an Extension route, with the JSON input and the result side by side (`PaneTabs` at phone width). `extensionRoutes` (`stores/extensionRoutesStore.js`, logic in `createExtensionRoutes.js`, tested in `extensionRoutes.test.js`) keeps the picked route and each route's input and last result until the project closes. Its editors are `MessageEditor`, which reports an edit at once: `svelte-codemirror-editor` waits 300 ms, so Call would send older text.
- `OverviewTab.svelte`: `panes` lists each pane's section components (`sections/`, drawn with `Section.svelte`, given `ext`). A container query makes one, two or three columns by the room beside the dock.
- `settings.js`: what an extension declares and what of it is saved, missing or changed.
- `SettingsForm.svelte`: draws `declared` at `values` and hands each change to `onChange`; it stores nothing. With `saved`, the values that came with the project are marked. `KeyField.svelte` is one API key, and `FieldRow.svelte` lays out both. `sections/SettingsSection.svelte` binds them to the store.
- `SettingsTab.svelte`: `SETTINGS_SECTIONS` (settings, the interface's start and notifications), which are the Overview's `main` pane, and on a phone this tab instead.
- `UninstallModal.svelte`, registered as `UninstallExtension` with `meta.ext`: Keep saved data (the default) or Delete, asked only when there is some.
- `PermissionList.svelte`: permissions in plain language, and "Can send project data outside Marasi" (`approvalWarns`: `exfiltrates`, and on iOS and Android with an interface, `opens`, anything that reads project data; links go by `exfiltrates` alone). With `replaced`, the new ones come first, marked (`permissionRows`).
- `sections/ActionsSection.svelte`: the extension's actions. A project action has Run; any other names its menu.

⌘S searches and ⌘\ toggles the sidebar (the `extensions` context); ↑ and ↓ move the selection, and focus with it when it is on a row.

## Extension actions

- **What is on offer.** `extensionActions` (`stores/extensionActionsStore.js`, logic in `createExtensionActions.js`) derives from `extensionManifests` (`createExtensionManifests.js`), which follows the extensions store and reads each running extension's manifest once per package digest, so a menu reads nothing as it opens. A new digest hides the old actions until its manifest is read.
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

## The interface

An extension's own HTML file, on a page of its own at `/extension/<installation id>`. Everything is in `lib/extensions/interface/` unless a path says otherwise. The ADRs dated 2026-12-28 hold the reasons.

- **What it declares.** `interfaceOf(manifest)` (`manifest.js`) reads and checks `clients["marasi-app"]`: every field, `styles` and `background` too. `label` is cleaned of what can't be seen and kept short for the rail; it may be a page of the app's own, so the window title, ⌘K and the frame use `title`, which names the extension too, and More and both prompts say both. A `problem` shows as a strip on the Extensions page (`stripsOf`, key `interface`) and the interface isn't offered. `extensionInterfaces` (`stores/createExtensionInterfaces.js`) lists those that can open.
- **Where it shows.** `+layout.svelte` draws the rail tiles and the phone's More tiles, and mounts `InterfacePages.svelte` once per project (`pagesKey`). That mounts an `InterfacePage.svelte` on the first visit, or as the project opens, and keeps it, hidden, until the extension is off or removed. Another package digest, or other permissions, is another component, so a new version starts afresh. `icons.js` has the icons `rail.icon` can name; any other shows the puzzle piece.
- **Approval on this device.** See "Approved per device" below.
- **Never at start.** `reopenablePath` (`route.js`) keeps Go from saving the page for a relaunch, and `routes/extension/[id]/+page.js` goes Home when the app loads there. `assets.go` serves the app for that address, since no file has its name.
- **Shortcuts.** `buildCatalog({ interfaces })` gives each a Go to action (`interfaceActionId`, by package ID), with ⌘⌥1–9 by position. The `interface` menu context has Reload and Manage. See `keybindings-and-menus.md`, and below for keys pressed inside an interface.

### Approved per device

Marasi's approval is for the Lua on the instance machine. Each device also keeps its own, for the HTML it received (ADR `2026-12-28-interface-approval-is-kept-per-device-by-html-hash`).

- **What is kept.** `interface_approval.go` keeps `interface_approvals` in the app's config, oldest first: the package ID, the HTML's SHA-256, the permissions, and whether the prompt said "Starts with the project" (`background`). HTML may run when it was approved with every permission the extension has now; the package digest and ID decide nothing, and neither does `background`. `ReviewInterface` also returns the permissions approved last for the package, which mark the new ones.
- **The store.** `interfaceApprovals` (`stores/interfaceApprovalsStore.js`, logic in `createInterfaceApprovals.js`) has `review(entry, html)`, `approve(entry, html)` and `cover(extension)`. Its value changes with each approval and each `development` mark.
- **At Open.** `InterfacePage`'s `open()` reads the HTML, each time and at Reload too, and runs the very text that was reviewed. Without an approval, the page is `ApproveInterface.svelte`, in the interface's place and with no frame. So an interface that is hidden, or mounted by something other than a visit, asks nothing on screen and runs nothing. Not now shows "Needs approval" with Review, and saves nothing.
- **With the extension.** Approve in the approval prompt calls `cover` for the digest that was reviewed, which reads its HTML once Marasi serves it: right away, or once an extension that is off is turned on in the same session. If that fails, the page asks.
- **Watched versions.** `development` on an extension is Marasi's mark for a version that `push --watch` put there. `review` answers `watched` for one that may run without an approval of its own: Marasi marks this digest now, and it has no permission beyond the package's last approval. It is never saved as approved. The mark can go with the same digest, by a normal install of the same bytes: `InterfacePage` then stops what ran as `watched` and asks, unless its HTML was approved. After Not now, only an approval starts it. The Extensions page shows the mark as Development.
- **What the prompts say.** The extension's prompt has an Interface section when the approval covers one (`openableInterface`), and both prompts say "Starts with the project" for one with `background`, and "Shows as" for a label that isn't its name (`InterfaceFacts.svelte`).

### Off on iOS

An iPhone or iPad runs no interface until Settings → Extensions → Extension interfaces is on (`ios_extension_interfaces` in the app's config, off by default). The other apps have no such setting.

- **One answer.** `interfacesAllowed` (`stores/interfacesAllowedStore.js`, from `interfacesMayRun` in `mayRun.js`) says whether interfaces may run here. Whatever shows, starts or approves an interface reads it, or `extensionInterfaces`, which is empty while it is false. It is false until the config is read.
- **While off,** there are no tiles, shortcuts, Open or pages, nothing starts with the project, the extension's prompt says and approves nothing about the interface, the Overview has no switch for it, and `stripsOf` adds "Interfaces are off" with Open Settings. The Lua runs as usual.
- **Turned on,** an interface asks at its first Open, unless this device approved the same HTML before. **Turned off,** every page unmounts, which closes its frame and bridge.
- **Checking it:** the `ios` case. `docs/app-store-review.md` has the notes for App Review.

### Started with the project

An interface with `background: true` starts by itself, hidden, when its project opens. One that hangs can share the page's thread and freeze the whole app, so the app never starts it a second time by itself.

- **What starts.** `InterfacePages` mounts those that `startsWithProject` (`stores/createInterfaceStarts.js`) allows, as if they were visited: an unapproved one waits, hidden, and runs nothing. So does one that may run, but whose approval didn't say "Starts with the project" (`agreed`, from `interfaceApprovals.review`): `InterfacePage` holds it back until it is visited, or its switch is turned on by hand. A watched version goes by the package's last approval. `sections/InterfaceSection.svelte` is the switch, by package ID, so for every project on this device, and shows what will happen (`selectedAgreed`). Off, it still opens when it is visited.
- **The guard.** `InterfacePage` calls `starts.begin` before it runs any interface with `background`, visited ones too. Go saves it in the app's config (`interface_start.go`, `interfaces_unproven`) before the frame exists, and drops it once the page has answered beside it for `PROVEN_MS`. After that the page reports every `REPORT_MS`; if it is silent for `interfaceSilence`, Go saves them again. If the save fails, the interface doesn't run.
- **Held.** What the config still names at the next launch, or at the next load of the window's page, isn't started. The Extensions page says so, with Start (`stripsOf`, key `held`). A hidden page reports that it runs none, since its timers may sleep, and a quit from a page that just answered holds nothing. Reports carry an ID of the page's load, since the last one of a page can come after the next page's first.
- **Without `background`,** nothing starts it but a visit, and the app never opens on an interface.
- **Checking it:** the `background` case. Its loop is in the app's own page, because Chrome gives a sandboxed frame a process of its own.

### The sandbox

`InterfacePage` reads the HTML and puts it in two nested `srcdoc` frames (`documents.js`), both `sandbox="allow-scripts"`, with one policy. The inner document inherits the outer's policy, so what an interface may use has to be allowed in both. The outer frame's `frame-src 'none'` is what stops the inner one from going anywhere, `/tools/` included. The policy and the SDK go before the extension's HTML, not into its `<head>`, which a comment could fake.

- **The port.** `relay.js` runs in the outer frame. When the inner one has loaded it tells `hostFrame` (`host.js`), which opens the bridge and sends one port. The SDK's port for key presses comes the other way ("Shortcuts inside it"). On any later load, or when the SDK says its page went (`pagehide`, with the opening's key), `relay.js` removes the frame and the page says "Interface stopped". Every message is checked by its `source`: any frame can post to any other.
- **What a policy can't stop.** WebRTC and native calls: `marasi-service.md`. `<link rel="preconnect">` and, in Chromium, a refused navigation still open a connection, whose host name can carry data. `frame_webrtc_darwin.m` and `frame_webrtc_linux.go` turn that off in WebKit, name lookups included, and `frame_preconnect_windows.go` in WebView2's profile. iOS and Android can't without cutting Interactsh and CyberChef off, so there the approval prompts warn: "Connections ahead of time" in `marasi-service.md`.
- **What the browser does with a link itself.** Its menu, a middle click and a drop never reach the page, so each desktop takes them away natively: `frame_links_darwin.m`, `frame_links_linux.go` and `frame_links_windows.go`. That holds only while an interface is on screen in some window, which `InterfacePages` reports (`ShowsInterface`, `frame_links.go`), so Interactsh and CyberChef, frames too, keep all of it. Then a frame's menu keeps what copies, pastes and edits. The app's own page keeps its whole menu, but on Linux, where WebKitGTK doesn't say which frame a menu is for, the page around the interface has no items for links and images either. On macOS and Windows the app's page can never be taken anywhere else, on Linux not while an interface is on screen.
- **The app's own tools come first.** Nothing done for interfaces may change Interactsh, CyberChef or Excalidraw.
- **Fails closed.** Where a desktop's web view couldn't be kept offline (`InterfacesBlocked`, `interfaces_blocked*.go`), no interface opens, and its page says why. The `blocked` case checks it.
- **A nested frame** with its own `srcdoc` can't be refused. It inherits the policy and gets no port.
- **The scripts.** `frontend/interfaceScripts.js` bundles `sdk/main.js`, `relay.js` and the styles as text (`virtual:interface-scripts`).

### The bridge

`openBridge(port, …)` (`bridge.js`) answers from the parts in `parts/index.js`, the interface's whole reach. Over the port, a call is `{id, op, args}`, answered by `{id, result}` or `{id, error: {code, message}}`. The app sends `{push: source, name, data}` by itself.

- **A part** is `{operations, sources, start}`. An operation or source names its `permission`, null for none; one that doesn't can't be listed. The bridge checks it against the extension as it is now, before `run` or `listen`. `run(mount, ...args)` checks its own arguments, and refuses with `refuse(code, message)` (`refusal.js`). `toAnswer` turns any other error into words without the control API's address.
- **`mount`** has `id`, `app`, `extension()` (as Marasi lists it now), `isShown()`, `isFocused()`, `wasUsed()` ("Outside its page"), `presses` ("Shortcuts inside it"), `push(source, name, data)`, and `call(what, (link, tokens) => …)`, which adds both tokens through the store's `call`.
- **It closes** when the extension isn't enabled at that digest any more, the store is cleared (another project or connection), or the page goes. A closed bridge answers nothing. For at most a second it still takes `whileClosing` operations that were on their way (only `store.set`), until the SDK's page says that it went.
- **The SDK** (`sdk/`): `link.js` is the other end of the port, with `request(op, ...args)`, `listen(source, name, callback)` and `onPush`. `errors.js` sends uncaught errors, `console.error` and `console.warn` to the log. `sdk/parts/` holds the methods of `window.marasi`, a part for each of the bridge's. Several parts can add to one namespace, such as `ui` (`install.js`).

### The look

`ui.theme`, `ui.on_theme` and the CSS that makes an interface look like the app.

- **The variables** (`--m-primary-500`, `--m-text-xs`, `--m-critical`) are made in `frontend/interfaceTheme.js` from `tfkr-theme.js`, `tailwind.config.js` and `severityColors.js`. `sdk/styles.css` has those that follow light and dark (`--m-page`, `--m-line`) and the `.m-*` classes. `interfaceScripts.js` puts both in the bundle as `css`. All of it is in the cascade layer `marasi`, so an interface's own rules win.
- **What changes live** is `themeOf` (`theme.js`), `{mode, text_scale, highlights, compact}`, from the `theme` store in `app.js`. Highlight labels are project data and stay out. `data-m-theme` on the interface's `<html>` is the mode, and `<style data-m-look>` holds `--m-scale` and `--m-highlight-<n>`.
- **The first paint** has it already: `innerDocument` writes the mode, both styles and `ui.theme` (the SDK script's `data-theme`) before the interface's HTML. The `look` part then pushes the look before `ready()` resolves, and at each change.
- **`styles: false`** leaves out both styles. `data-m-theme` and `ui.theme` stay.
- **Checking it:** the `look` case compares the example with the app's own components in both modes, so a change to the app's buttons, fields or badges that `styles.css` doesn't follow fails there.

### Shortcuts inside it

The app can't see a key pressed in the frame, so the interface passes it on.

- **The keys.** `shortcutsForInterfaces` (`keybindings/app.js`, over `keybindings/interfaceShortcuts.js`) lists the bindings of the `global` and `interface` contexts, and the `shortcuts` part sends them at the start and whenever `menuDispatcher` is configured: a binding, the profile, the rail order, an interface more or less.
- **The press.** `sdk/parts/shortcuts.js` takes those keys at the window, before any listener of the extension's, and sends back what the browser said of the key. `parts/shortcuts.js` makes the binding of it, and `menuDispatcher.press` looks up what it runs now, among those two contexts. The interface must be on screen and have the focus (`mount.isShown()`, `mount.isFocused()`).
- **Only real presses** (see the sandbox ADR). They have a port of their own, `mount.presses`, which the SDK opens as it starts and `relay.js` passes on with "loaded". There is no `shortcut` operation. The extension's code runs in the same window, so what touches that port or reads the event may use only functions taken at the start (`sdk/presses.js`), and the port must never get a message: its event would show it. The app also asks `mount.wasUsed()`, but for Escape, which no browser counts. A held key runs its action once.
- **Fields.** A focused field keeps unmodified keys and those that edit text (`EDITS`), even when a profile binds them. The SDK says with each press whether it was in a field, and the app decides (`interfaceShortcuts.js`). Every other binding runs from a field too.
- **The focus coming back.** When the menu or a modal closes, `overlayIsolation.js` focuses the outer frame. `relay.js` hands that on, and `sdk/focus.js` returns it to the field that had it, since the browser forgets that while the frame is inert. `InterfacePage` takes the focus away as its page is hidden: WebKit wouldn't, and the app would get no keys.

### On a phone

- **Room.** `InterfacePage`'s own style ends the frame above the keyboard and the home indicator, from the app's inset variables (`ui.md`, "Insets"). A frame knows none of them.
- **Gestures and the keyboard.** The app sees no touch made in the frame. The `touch` part tells the SDK it is on a phone (`mobile`, phone or tablet), and `sdk/parts/touch.js` then passes on the two-finger swipe down and scrolls the field in use into view when the page gets shorter. The swipe goes on the private port of the key presses (`sdk/presses.js`), as real fingers lift. `mount.wasUsed()` can't judge it: iOS counts taps as use, not swipes.
- **A frame in a frame.** Until its size changes, WebKit on iOS and macOS leaves it unpainted as it opens, and Android's web view doesn't scroll it after a menu or modal over it closed. So `InterfacePage` (`refresh`) makes it a pixel shorter for a moment: as it opens on every platform, and after a menu or modal on phones. Headless Chrome shows neither fault, so the `interface` case checks only the change of size.
- **Styles.** `sdk/styles.css` has the touch sizes under `(pointer: coarse)` and stacks panes under 40rem.
- **Long presses.** iOS's link preview is off for the whole app (`app_options_ios.go`): it would load an interface's link with no question asked.
- **Checking it.** A case that exports `phone` gets a paired Android phone in Chrome, and `t.hold({ width, height, top, right, bottom, left, keyboard })` turns or folds it. Set `INTERFACE_SHOTS` to a folder for the `phone` case's pictures. Its keyboard, bars and gestures are stand-ins, so check a change on a simulator and an emulator too.

### The project's data

`documents`, `settings`, `traffic`, `logbook`, `launchpad` and `scope` have a part each on the bridge, and share `sdk/parts/project.js`, which only passes calls on. Names, arguments and results are the Lua API's (`marasi extension api`), with null for nil and a Uint8Array for bytes; the control API's differ, so `shapes.js` turns its answers into Lua's.

- **Arguments.** `arguments.js` checks each one before anything is sent. `id` is what keeps an address inside its route. `fields` refuses an unknown field, and leaves out one that is null, as Lua does with nil.
- **Sending.** `send(mount, method, path, options)` (`request.js`) adds both tokens.
- **Documents.** The owner is always the mount's extension. `marasi.settings` and `marasi.store` (`STORE_KIND`, see Stores) can be read but not written, so a write reads the Document's kind first.
- **Where Lua and a route differ.** A traffic page comes back to front. `launchpad.get` takes the entry count and last status code from the list. `scope.check` gives `[in_scope, rule_id]`, Lua's two values, and everything is in scope while the switch is off, which the route doesn't say. A bulk highlight and a note's delete can't tell a pair that is gone, so the pair is read too.
- **Events.** `traffic.on` and `documents.on` take Marasi's event names without their own prefix: `request`, `response`, `changed`, `metadata.updated`, `note.updated` and `note.deleted`; `created`, `updated`, `deleted`, `attachment.created` and `attachment.deleted`. They carry Marasi's payload. The bridge forwards nothing while the service has another project open than the app shows.
- **Missed events.** `on_resync` runs each time the stream opens again. A restarted service loads the project afresh, so the interface starts afresh too.
- **Left out.** Launches and scope changes: the control API can't mark them as the extension's.

`interface-checks/cases/project.js` compares every read and write with what Lua gives for the same call, and the SDK's methods with `marasi extension api`. A Marasi update that changes either fails there.

### Stores

`marasi.store(name, initial, { persist })` (`sdk/parts/stores.js`) gives a store with Svelte's `subscribe`, `set` and `update`, the same one each time for a name. It has two things more: `ready`, a promise for the saved value, and `error`, a store of why it couldn't be read or saved (`code`, `message`), or null. Without `persist` nothing leaves the page.

- **Where it is kept.** One Document per store, of the kind `marasi.store`, with the store's name and the bare value as its body. Marasi doesn't reserve the kind, so Lua can write one, or a second of the same name; two clients can make one each at once. All use the one with the lowest id, and a client that finds its own isn't that one moves its value there and deletes its own. A Document that goes puts the store back at `initial`.
- **Who saves.** The interface hands each change to the app at once, and `interfaceStores` (`stores/createInterfaceStores.js`) writes: the first change right away, then at most every 300 ms. So what isn't saved yet is in the app, and outlives the frame.
- **Closing.** A closed bridge saves what is left: after Reload, for a new version (with its token), and once the extension is off, but not for an uninstalled one. A change that was still on its way counts too ("The bridge"). The next opening of the same store waits for all that before it reads, a second longer when the old page hangs. The app also saves before its own project change, and before it switches connection or restarts, stops or updates the service (`saveBeforeLeaving`, at most a second) and, as far as the web view lets it, on `pagehide`. When another client changes the project, up to 300 ms of changes are lost.
- **Last write wins,** for the whole value, with no revision check. Each change has a number, and the app names the last one it had with everything it tells, so an older answer never replaces a newer value.
- **A failed write** keeps the value and sets `error`, also in the log. It is tried again at the next change, once the stream opens again, and at closing. Until then another client's change doesn't replace it.
- **Changes before `ready`** are made again on top of the saved value. `$store.field = x` sets the whole value, so an interface that does it early should wait for `ready`.

### Outside its page

`parts/page.js` holds what an interface does in the app's own page: `marasi.ui.toast`, `open`, `copy`, `save_file`, and its links.

- **A click or key press.** `mount.wasUsed()` resolves to whether the researcher used the interface in the last 5 seconds or so. The app asks the outer frame (`used?`, `host.js` and `relay.js`), which reads its own `navigator.userActivation`. The browser marks that frame for a click or key in the frame inside it, not for one elsewhere in the app, and no script can set it. Any part can call it. Nothing the interface says about itself counts, `isTrusted` included: its code can take the port and send what it likes.
- **What that doesn't say.** Which thing was clicked, or what the researcher meant. A hostile interface can wait for any click, then copy, open a save dialog or follow a link of its choice, several times in those seconds. So a file goes through the save dialog, and a link through the prompt.
- **Toasts.** Every toast of an interface goes through its `toaster.js`, those of `ui.open` too: one at a time, at most one a second, with the extension's name.
- **Links.** `sdk/parts/page.js` takes each click on a link, since following it would stop the interface. The app opens a whole `http` or `https` address (`webAddress` in `address.js`), at once when the extension `exfiltrates`, at most one a second. Otherwise `OpenLinkModal.svelte` asks. It never shows over another modal, closes with its interface, and turns Open on after a second, so a click already on its way can't land on it. `#part` scrolls; any other link does nothing.
- **Go.** `open_link.go`: `OpenLink` (Wails' own way runs a command, which phones don't have) and `CopyText` (a web view lets a page copy only in a click of its own). In a server build, `MARASI_OUTSIDE_LOG` names a file that gets what would have been opened, copied and saved. The checks read it with `t.outside()`.

### For authors

- **The guide** is `docs/extension-interfaces/README.md`, and `styles.md` beside it lists every class and variable.
- **The types** of `window.marasi` are `sdk/marasi.d.ts`, by hand. `types.test.js` holds them to the SDK's methods, option fields and events, and the `types` case to what a real Marasi answers and to the Lua API's options.
- **The starter** is `extension-starter/`: Vite and Svelte, its dependencies pinned, with copies of the types and `styles.md`, which `interfaceTheme.test.js` compares. The `starter` case installs, builds and pushes a clean copy with `push --watch`. It needs the npm registry, or npm's cache.

### Adding to it

Each kind of thing has a file of its own, and one line in a list. The lists have a commented place for each, so that several branches can add theirs without touching the same lines.

| To add | Write | List it in |
|---|---|---|
| Operations and events of the bridge | `parts/<name>.js` | `parts/index.js` |
| Methods of `window.marasi` | `sdk/parts/<name>.js` | `sdk/parts/index.js` |
| What a part needs of the app: a store, toasts | | `interfaceApp()` in `app.js` |
| Unit tests, with the SDK, a real port and a fake Marasi | `<name>.test.js`, over `openInterface` (`testKit.js`) | |
| End-to-end checks | `frontend/interface-checks/cases/<name>.js` | |
| The example's use of it | `interface-checks/extensions/example/web/parts/<name>.html` | |
| A method's type, and its option fields and events | `sdk/marasi.d.ts`, then `cp` it to `extension-starter/` | |
| The hostile extension's attacks | `interface-checks/extensions/hostile/web/attacks/<name>.html` | |

- **Permissions:** add what an example needs to its `manifest.json`, and leave the hostile one without any.
- **Styles:** a class goes into `sdk/styles.css` with a comment that says what it is for, and into the example's `look.html`, which a test holds to every class. List it in `docs/extension-interfaces/styles.md` too, and `cp` that to `extension-starter/`. Use the variables, never a colour of your own.
- **Global actions:** a new one can be faked by an extension, so it must not delete data or send it out without asking.

### Checking it

`scripts/check-interfaces.sh [case …]` runs `interface-checks/run.js`: each case gets the server build, a real Marasi service and headless Chrome of its own (`t`, in `app.js`), as many at once as there are cores. To repeat a case without building again: `MARASI_CLI=… node frontend/interface-checks/run.js <case>`.

- **What `t` has.** `t.install` approves the interface on the device too, straight through the app's binding; with `{ device: false }` its page asks (`cases/approval.js`). `t.watch` runs the real `push --watch` (`cases/watch.js`). `t.secondClient()` is another browser on the same app, with the same clicks and looks (`cases/clients.js`).
- **Waiting.** Use `t.until`, `t.holds` and `t.shows`, whose limit is a minute, for a busy machine. Never look once after a fixed wait for something that should happen; a fixed wait only shows that something doesn't.
- **Keys.** Chrome gets a shortcut the app leaves alone, and acts on it on Linux: Ctrl+J opens its downloads in a tab over the app's, whose page then sleeps. Press only keys it has no use for.
- **One process for all cases.** A case mustn't change `process.env`: Vite's `build` sets `NODE_ENV`, which made another case's `npm ci` leave out its dev dependencies. Give such a tool its own process (`svelte/build.js`).
- **The example** uses the whole SDK. `types.test.js` holds it to every method, and `interfaceTheme.test.js` to every class.
- **The hostile extension** runs every attack that stays on the page at its first opening, then one that leaves at each Reload (`cases/hostile.js`, in two clients at once). `attack(name, run, { answers: true })` is for one that ends by itself: without an answer it counts as getting through. `cases/permitted.js` runs it with `network` and `hooks:write`. `listener.js`, with a port per attack, says what was sent, a bare connection included. `cases/page.js` and `cases/shortcuts.js` try what a real click or press could give it.
- **WebRTC.** The server build leaves it on, since its page is in the researcher's own browser. The cases that export `webRTCOff` run the app's own frame script, with the frames in the page's process: Chrome misses some frames in a process of their own.
- **By hand, in a real build.** Make both packages with `node frontend/interface-checks/packages.js DIR`, start `node frontend/interface-checks/listener.js PORT HOST`, and approve the hostile one with `--set listener=http://HOST:PORT`. Open it, then Reload until its page says "That was the last". It lists each attack as blocked, OUT or not tried yet, over all openings, until the service restarts. Only the listener knows what was sent, so it must have printed nothing. With a name as HOST, each attack uses a name of its own (`a<n>.<name>`), so a watch on lookups says which one made it. On macOS, a name under `.local` is looked up by multicast (UDP 5353), which any program can watch; look up a name of your own as well, to see that the watch works.
