# Dashboard, listener, and appearance

## Sub-features

- Startup on the local Marasi service (start or attach), and Home's figure tiles, each opening the page it counts
- Home's project size, Pending row, Responses by status and Findings breakdowns, and the Service log (docked on Home in a large desktop window, else the bottom drawer)
- Listener status (live from `listener.*`) and listener reconfiguration
- Open Project, Download Certificate, and Start Chrome actions
- Export Project, and the rail's Color Scheme tile (`[data-testid=color-scheme-tile]`), which also toggles light and dark
- Switching and managing projects: the `Projects` manager (open, filter, sort, rename, duplicate, delete), the opening screen (steps, a locked project), and the refusal while Checkpoint holds items
- Global light/dark appearance toggle; the app reopens in the scheme chosen last (`⌘⌥⇧T`, Settings › Appearance › Dark mode), else the system's
- The Connections modal: the rail's connection tile (`[data-testid=connection-tile]`, the connection's name, `Local`) or `⌘9` (`global.connections`, `Connections…` in the menu). It holds every connection control: Restart, Stop, service updates and channel, the local CLI path and carried CLI, and When quitting (Settings has no Connection section)

## How to get to it (user POV)

Launch Marasi or select the rail item titled `Home`. The command shortcut is `Command+1`. Until the app reaches the service, the start screen says `Starting Marasi…`, `Connecting to Marasi…`, or `Connecting to <name>…` for a remote (`[data-testid=connection-status]`); a failure says `Couldn't reach <name>` and shows the CLI's or service's error and `Retry`. While starting, connecting or failed, `Connections…` (`[data-testid=startup-connections]`) opens the Connections modal over the start screen. Home's counts, scope and listener come from the service: a project load fills them from `GET /project/bootstrap`, and refreshes (or a Marasi without it) read `GET /dashboard`, `/scope`, `/listener/status` and `/traffic/count/by-field` (`homeStore`); the Service log's lines come from `serviceLogStore` (`GET /logs`, live by `log.added`; extension names from `GET /extensions`); In Checkpoint, Armory runs and Test cases done come from the Checkpoint, Armory and Logbook stores. Home (`[data-testid=home-overview]`) shows the project name (`[data-testid=home-project]`) with the capture controls (`[data-testid=home-capture]`): the listener address and port, `Stop`/`Start`, `Open Project`, `New Project` (`[data-testid=home-new-project]`), `Download Certificate`, `Start Chrome` (not on a phone; these two are hidden while the capture checklist shows) and `Service log`. From 40rem up they form a row that wraps between controls, never clipping one; below it they stack full-width, with Open Project and New Project sharing a row. Under them are eight figure tiles (`[data-testid=home-figure]`, `data-figure` = `pairs`, `intercepted`, `notes`, `launchpads`, `held`, `armory`, `test-cases`, `scope`; the value is `[data-testid=home-figure-value]`). Each opens the page that lists what it counts: Pairs the unfiltered Ledger, Intercepted the Ledger with `metadata.intercepted = true`, With a note the Ledger with `note:*`, Test cases done the Logbook's test cases, and the rest Launchpad, Checkpoint, Armory and Compass. Until the counts and scope are first read, their tiles show a pulsing ghost bar (`.ghost`) in place of the value.

Under the project name, `[data-testid=home-project-size]` shows the project file's size (`1.9 MB`, 1024-based). Above the tiles, Pending (`[data-testid=home-pending]`) lists only what needs the researcher, each a `[data-testid=home-pending-item]` card with `data-pending` = `listener` (`Listener is off`, a click starts it), `held` (`N intercepted in Checkpoint`), `intercept-all` or `urgent` (unfinished Critical/High findings, opening the Logbook filtered to them); with none it shows `[data-testid=home-pending-clear]` (`All clear`). Under the tiles, `[data-testid=home-breakdowns]` holds Responses by status (`[data-testid=home-status-class]`, `data-class` = `2xx` … `5xx`, from `/traffic/count/by-field?field=status_code`; a row opens the Ledger at that range, such as `status_code >= 200 status_code < 300`) and Findings (`[data-testid=home-findings-heading]` reads `None`, `N · all done` or `N · M unfinished`; `[data-testid=home-severity]` rows). The Ledger applies its content-type exclusion to that query, so `2xx 5` can open `4 matching`. The Service log (level filter `[data-testid=service-log-level]`, lines `[data-testid=service-log-line]`; a line that names a pair opens it in the Ledger) docks on Home as `[data-testid=home-service-log-panel]` when the window is at least 80rem wide and 42rem tall and not a phone, which includes the verification viewport (`1600x900`): there the capture controls drop the `Service log` button, and `⌘⌥L` (`Open Service log`) scrolls the docked log into view instead of opening the drawer. In a smaller window the button and `⌘⌥L` toggle the bottom drawer (`[data-testid=service-log]`), and going to Home closes that drawer once the log docks. Proven at `1600x900`:

```json
{"name":"home-overview","steps":[{"waitSelector":"[data-testid=home-project-size]"},
 {"waitSelector":"[data-testid=home-service-log-panel] [data-testid=service-log-line]"},{"waitNoSelector":"[data-testid=home-service-log]"},{"key":"cmd+alt+l"},{"waitNoSelector":"[data-testid=service-log]"},
 {"click":"[data-testid=home-listener-toggle]"},{"waitText":"Listener is off"},{"click":"[data-testid=home-pending-item][data-pending=listener]"},{"waitNoSelector":"[data-pending=listener]"},
 {"click":"[data-testid=home-status-class][data-class=\"2xx\"]"},{"waitPath":"/ledger"},{"waitText":"matching"}]}
```

A fresh project shows the capture checklist (`[data-testid=capture-checklist]`, steps `capture-listener`, `capture-client` and `capture-pair` with `data-done`) in place of `All clear`, the figures and the breakdowns; the first pair ticks it, and the figures return about 2.5 s later, so send a request through the proxy before the recipe above. With pairs and nothing pending it shows `All clear`; after the Logbook recipes save a High finding, Pending shows `1 Critical/High finding unfinished`, which opens the Logbook's findings. The recipe leaves the Ledger on a status query; clear it (`[aria-label="Clear query"]`) before recipes that look for other rows.

Shortcuts: every menu shortcut for this feature is a catalog action in context `global` (Home has no page menu; its buttons share the global actions) in `frontend/src/lib/keybindings/catalog.js`; the Marasi menu (`⌘K`) on the page lists them with their current keys.

## Driving it with Chrome CDP

Run `scripts/drive.sh dashboard`. It clicks the actionable `[title="Home"]` through Chrome DevTools and requires Home's root, `[data-testid=home-overview]`, in the resulting DOM. Pair it with `scripts/doctor.sh`, which proves the service runs in the isolated config dir, owns the proxy port, and has its scratchpad project.

### Live listener over `/events`

Change the service behind the app and wait for Home to follow, without navigating. Moving the proxy listener over the control API sends `listener.updated`. Proven:

```sh
NP=<free port>
curl -s -H "Authorization: Bearer $(cat "$MARASI_VERIFY_STATE_DIR/service-password")" -X POST "$(cat "$MARASI_VERIFY_STATE_DIR/control-url")/listener/update" -d "{\"address\":\"127.0.0.1\",\"port\":$NP}"
printf '%s\n' "$NP" > "$MARASI_VERIFY_STATE_DIR/proxy-port"
```

```json
{"name":"live-listener","steps":[
 {"waitText":"127.0.0.1:<NP>","within":"[data-testid=home-listener]"}]}
```

### Start versus attach

Launch in attach mode (default), then clean up: `service-after-quit.txt` reads `service_after_app_quit=running`. Launch with `MARASI_VERIFY_SERVICE=app`, drive Home, then clean up: it reads `running`, because When quitting is Ask and `TERM` answers no question; with When quitting set to Stop Marasi it reads `stopped`. In app mode, `ps -ww -o command= -p "$(cat "$MARASI_VERIFY_STATE_DIR/service.pid")"` shows `--port <proxy port>` and `--control-address 127.0.0.1:0` and never the password, which the app passes as `MARASI_PASSWORD`.

Drive the listener button (`[data-testid=home-listener]`, `Listener off` when the service has none) and its adjacent start/stop toggle (`[data-testid=home-listener-toggle]`, `Stop` / `Start`, also `⌘⌥P` and `Stop Listener` / `Start Listener` in `⌘K` under Project) only when listener control or reconfiguration is under test. The `Setup Listener` modal starts, moves or stops the service's listener (`POST /listener/start`, `/listener/update`, `/listener/stop`), showing `Stop Listener` + `Update` when active and `Start Listener` when off, seeded from the last active endpoint (or the app's default listener). Proven, with `<NP>` a free port (then write it to `proxy-port`):

```json
{"name":"listener-modal","steps":[
 {"click":"[data-testid=home-listener]"},{"waitText":"Setup Listener"},{"click":"input[placeholder=\"8080\"]"},{"key":"cmd+a"},{"insert":"<NP>"},
 {"text":"Update"},{"waitText":"Listening on"},{"waitText":":<NP>","within":"[data-testid=home-listener]"}]}
```

The interface select lists the service host's addresses as `<address> · <interface>`, then `0.0.0.0 · all interfaces`, then loopback, as Share does. The service reports a listener on all interfaces as `[::]:<port>`; the modal then reopens on `0.0.0.0 · all interfaces`, and Home, the modal and the toast read `[::]:<port>`. The select has focus when the modal opens, so `{"key":"0"}` picks it. Proven:

```json
{"name":"all-interfaces","steps":[
 {"click":"[data-testid=home-listener]"},{"waitText":"Setup Listener"},{"waitSelector":"select:focus"},{"key":"0"},
 {"click":"input[placeholder=\"8080\"]"},{"key":"cmd+a"},{"insert":"<NP2>"},
 {"text":"Update"},{"waitText":"Listening on [::]:<NP2>"},{"waitText":"[::]:<NP2>","within":"[data-testid=home-listener]"}]}
```

`<NP2>` is a different free port. On Linux, keeping the current port is refused: the service binds the new wildcard address before releasing the old loopback one, so the update is `409 Conflict` (`binding proxy listener on 0.0.0.0:<port>: … address already in use` in `instances/default.log`), and the listener stays on `127.0.0.1:<port>`; `marasi listener update --address 0.0.0.0 --port <same port>` gives the same 409. Write `<NP2>` to `proxy-port` afterwards, since doctor checks it.

Then `lsof -nP -iTCP:<proxy port> -sTCP:LISTEN` shows `*:<proxy port>`, and `curl -x http://<LAN address>:<proxy port> http://example.com/<marker>` appears in the Ledger.

Stopping and starting the proxy listener without stopping the service works from all three places — the Home toggle (`[data-testid=home-listener-toggle]`), the `Setup Listener` modal (`[data-testid=listener-modal-stop]` / `[data-testid=listener-modal-submit]`), and `⌘⌥P` / `⌘K` (`Stop Listener` / `Start Listener`). Starting again reuses the last active address and port.

`lsof -nP -t -iTCP:<NP> -sTCP:LISTEN` must print the service PID (`service.pid`), not the app's. Prove Open Project with `scripts/drive.sh dashboard compare "Open Project" "cmd+alt+o"`; that clicks the dashboard button and then sends `⌘⌥+O` (the catalog's `global.open-project` action), and both must paint the same `Projects` overlay. Compare waits for the overlay text to settle before capturing, because the modal's list stays empty until the service's project list arrives. `Open Other…`, Download Certificate and Copy Certificate need a native dialog or the clipboard; see [native.md](native.md) for what the server build shows and how to check them.

Run `scripts/drive.sh dashboard theme` to leave Home for Settings, toggle light/dark mode with `Command+Option+Shift+T` (`global.toggle-light-mode`; `Command+U` is not bound to it), and toggle it back. This proves the global shortcut reads the live theme after navigating away from the dashboard.

The chosen scheme lives in the page's `localStorage` (`modeUserPrefers`, `false` for dark), not in `marasi_appconfig.yaml`; with no choice yet the app follows the system. Prove it with `{"key":"cmd+alt+shift+t"},{"waitSelector":"html.dark"}`, then `scripts/restart.sh` (which keeps Chrome's profile) and `{"waitSelector":"html.dark"}` on the relaunched page.

Home's counts follow traffic without navigating. Proven, with a request sent through the proxy (`curl -x http://127.0.0.1:<proxy port> …`) a few seconds after the drive starts on a fresh project:

```json
{"name":"live-counts","steps":[{"waitSelector":"[data-testid=capture-pair][data-done=false]"},{"waitSelector":"[data-testid=capture-pair][data-done=true]","timeoutMs":15000},{"waitText":"1","within":"[data-figure=pairs] [data-testid=home-figure-value]","timeoutMs":15000}]}
```

Prove the Connections modal with `scripts/drive.sh dashboard compare "Local" "cmd+9"`: the rail tile and `⌘9` both paint `Connections` (the connection list, `Add connection`, and the picked connection's details). Add connection also lists unsaved running local instances under `[data-testid=add-local-running]` (rows `[data-testid=add-local-running-item]`: instance, project, proxy listener, version, and Add). Proven with a second isolated instance named `extra` that had no saved connection yet; one-click Add saves a connection for that instance's current proxy port.

The details (`[data-testid=connection-detail]`) read top to bottom: the name, `This machine · instance default · linux` (`connection-where`), `Marasi dev · API 1` (`connection-service-meta`) and the status (`connection-status`, `Connected`); the action bar (`connection-actions`); one contextual slot (`connection-context`: an inline confirm, an update's progress, an error); Project; Password and Share (`ConnectionAccess.svelte`); and a collapsed disclosure, `Channel, CLI path & quit behavior` (`connection-setup-toggle`, summary `dev · quit: ask`). For a `dev` service, which is what `MARASI_VERIFY_CLI` built from source runs, the action bar is only `Restart` and `Stop`, and the disclosure has no `Update channel` or `Reinstall`: `Check update`, `Update to <version>`, `Restart to apply`, the channel switch, Reinstall and the rail tile's update dot (`connection-tile-update-dot`) need a release or nightly service (`frontend/src/lib/connection/detail.js`). Opened, the disclosure lists `Local CLI path` (`connection-cli-location`: `<path> · PATH`, with `Change`, and `Use PATH` for a custom path), a `Carried CLI` row (`<version> · included in app, offline`, with `Reinstall & restart` when matching the located CLI or `Install & restart` when differing; a development `launch.sh` build carries none, so the row is absent), and `When quitting Marasi App` (`connection-quit-ask|keep|stop`: `Ask`/`Keep running`/`Stop`, saved to `when_quitting` in `marasi_appconfig.yaml`). The details pane scrolls inside the modal; the driver scrolls a control below its edge into view. Proven (`when_quitting: keep`; set it back with `connection-quit-ask`):

```json
{"name":"conn-quit","steps":[{"key":"cmd+9"},{"waitSelector":"[data-testid=connections-modal]"},{"waitText":"Connected","within":"[data-testid=connection-status]"},{"click":"[data-testid=connection-setup-toggle]"},{"waitSelector":"[data-testid=connection-setup-body]"},{"click":"[data-testid=connection-quit-keep]"},{"waitSelector":"[data-testid=connection-quit-keep][aria-checked=true]"},{"waitText":"quit: keep","within":"[data-testid=connection-setup-summary]"},{"key":"escape"},{"waitNoSelector":"[data-testid=connections-modal]"}]}
```

`Restart` (`connection-restart`) sends `POST /service/restart`. On a run the app did not start (attach mode) or a remote it first asks inline: `Restart Local?`, `Active connections will drop while the project reopens.`, `connection-restart-cancel` / `connection-restart-confirm`. The service hands its listeners to a new process (a new PID and `run_id`, the same proxy port, control address and password), the app reconnects and reloads the project, and Home's log gets another `Marasi Service Started` row. Doctor then records the new service PID. Proven:

```json
{"name":"restart","steps":[{"key":"cmd+9"},{"waitSelector":"[data-testid=connections-modal]"},{"click":"[data-testid=connection-restart]"},{"waitText":"Restart Local?"},{"click":"[data-testid=connection-restart-confirm]"},{"waitText":"Reconnected to Local","timeoutMs":30000},{"waitText":"Connected","within":"[data-testid=connection-status]","timeoutMs":30000},{"key":"escape"},{"waitNoSelector":"[data-testid=connections-modal]"},{"waitText":"Marasi Service Started","within":"[data-testid=home-service-log-panel] [data-testid=service-log-line]:first-child","timeoutMs":20000}]}
```

The `Reconnected to Local` toast lasts 3 s, so the recipe waits for it right after confirming. The Service log lists the newest line first; confirm the restart added a line by comparing its time with the line before, and run `scripts/doctor.sh` to see the new service PID.

With a Checkpoint item held, the confirmed restart is refused and `Checkpoint has intercepted items` opens over the modal with `Forward or drop them to restart.` and `Open Checkpoint`. With unsaved work (a Launchpad draft, Logbook edits, an open CyberChef recipe or Excalidraw drawing, an Armory run) Restart first asks the native unsaved-work question, which the server build declines: nothing happens and no request is sent ([native.md](native.md)).

### Switching and managing projects

`⌘⌥O` or `Open Project` opens `Projects` (`[data-testid=projects]`), the project manager over the service's named projects (`GET /project/list`). The header reads `<n> project(s) · <size> on disk` (`[data-testid=projects-summary]`, not narrowed by the filter) beside the filter field (`input[placeholder="Filter by name or path"]`, focused on open). The table (`[data-testid=project-row]`) has NAME (the name and its folder), SIZE, REQUESTS and MODIFIED; each header is a button that sorts it (`th[aria-sort]`), MODIFIED newest first by default. The project the service has open carries an `Open` badge and its Rename, Delete and Open are disabled (Duplicate stays enabled; the Open button's title says `Already open`). The open project's row also has Export (`[data-testid=project-export]`, disabled on every other row; `⌘⌥E` or `Export Project` in `⌘K` do the same), which opens `[data-testid=export-project-modal]` ([native.md](native.md)). Each other row has icon buttons `Rename <name>`, `Show in Finder` (`[data-testid=project-reveal]`, local desktop only), `Duplicate <name>` (`[data-testid=project-duplicate]`), `Delete <name>` (`[data-testid=project-delete]`) and an `Open` button (title `Open <name>`). The footer has `Open Other…` (native dialog, [native.md](native.md)) and `New Project`. Escape closes it.

- Filtering narrows by name or path; text that matches nothing reads `No projects match`, and text with a path separator that matches nothing gives one `Open path` row for that path. Enter or a double-click opens the selected row, as does its `Open` button or ↑/↓ then Enter; the toast reads `Opened <name> project`. A name or path opens through `POST /project/open`; check `GET /service/status`'s `project`.
- Rename (pencil) swaps the name for a field with the whole name selected, so typing replaces it; Enter saves with a toast `Renamed to <name>` and selects the renamed row.
- Duplicate copies a project (open or closed) beside the original under its first free `-copy` name, toast `Duplicated as <name>-copy`, and selects the copy.
- Delete swaps the row's buttons for `Delete` (`[data-testid=project-delete-confirm-button]`) and `Keep` (`[data-testid=project-keep]`). `Keep` leaves the project; `Delete` removes it for good, toast `Deleted <name>`, and the summary drops by one. Escape undoes the rename or confirm before it closes the manager.
- Rename and Delete go through `project rename|delete` on the service, which refuses a project that is open (its `-wal` and `-shm` files go with it), so the open row's Rename, Delete and Open buttons are disabled; Duplicate stays enabled.

A drive starts only from a page with no overlay, so open the manager inside the recipe, and run `scripts/reset.sh` before the next drive. Proven, with `acme` open (created by `new-project-default` below) and `scratchpad` closed:

```json
{"name":"manager-rename-delete","steps":[{"key":"cmd+alt+o"},{"waitText":"2 projects","within":"[data-testid=projects-summary]"},
 {"click":"button[aria-label=\"Duplicate scratchpad\"]"},{"waitText":"Duplicated as scratchpad-copy"},{"waitText":"3 projects","within":"[data-testid=projects-summary]"},
 {"click":"button[aria-label=\"Rename scratchpad-copy\"]"},{"insert":"tmp-two"},{"key":"enter"},{"waitText":"Renamed to tmp-two"},
 {"click":"button[aria-label=\"Delete tmp-two\"]"},{"waitSelector":"[data-testid=project-delete-confirm]"},{"click":"[data-testid=project-keep]"},{"waitNoSelector":"[data-testid=project-delete-confirm]"},
 {"click":"button[aria-label=\"Delete tmp-two\"]"},{"click":"[data-testid=project-delete-confirm-button]"},{"waitText":"Deleted tmp-two"},{"waitText":"2 projects","within":"[data-testid=projects-summary]"},
 {"click":"input[placeholder=\"Filter by name or path\"]"},{"insert":"zzz"},{"waitText":"No projects match","within":"[data-testid=projects]"},{"insert":"/x"},{"waitText":"Open path","within":"[data-testid=projects]"}]}
{"name":"manager-open","steps":[{"key":"cmd+alt+o"},{"waitText":"2 projects","within":"[data-testid=projects-summary]"},
 {"click":"button[title=\"Open scratchpad\"]"},{"waitText":"scratchpad","within":"[data-testid=home-project]","timeoutMs":20000},{"waitText":"Opened scratchpad"}]}
```

The service's projects folder then holds only `acme` and `scratchpad` again.

`New Project`, `⌘⌥N` (`global.new-project`, also `New Project` in `⌘K` under Project, and from any page) opens `New Project` (`[data-testid=new-project-modal]`), and `⌘⌥N` closes it again; `scripts/drive.sh dashboard compare "New Project" "cmd+alt+n"` proves both paths paint it. The modal has a name (`[data-testid=new-project-name]`), the location (`[data-testid=new-project-location]`, the service's projects folder from `GET /project/list`), `Change…` (`[data-testid=new-project-change-folder]`, local only) and, once changed, a reset (`[data-testid=new-project-default-folder]`); the hint line (`[data-testid=new-project-hint]`) shows the file it will make or why it can't. It never opens an existing project: a name the projects folder holds (ignoring case) reads `<name> already exists`, a file already in the chosen folder `<name> already exists there`, and Create stays disabled. The folder picker is native, so launch with `MARASI_PROJECT_FOLDER=<absolute dir>` and `Change…` takes that folder. Proven (launched with `MARASI_PROJECT_FOLDER=/tmp/vnp-elsewhere`):

```json
{"name":"new-project-default","steps":[{"click":"[data-testid=home-new-project]"},{"waitSelector":"[data-testid=new-project-modal]"},
 {"waitText":"/marasi/projects","within":"[data-testid=new-project-location]"},{"click":"[data-testid=new-project-name]"},{"insert":"acme"},
 {"click":"[data-testid=new-project-create]"},{"waitText":"acme","within":"[data-testid=home-project]","timeoutMs":20000},{"waitText":"Created acme project"}]}
{"name":"new-project-folder","steps":[{"click":"[data-testid=home-new-project]"},{"waitSelector":"[data-testid=new-project-modal]"},
 {"click":"[data-testid=new-project-name]"},{"insert":"ACME"},{"waitText":"ACME already exists","within":"[data-testid=new-project-hint]"},
 {"waitSelector":"[data-testid=new-project-create][disabled]"},{"click":"[data-testid=new-project-change-folder]"},
 {"waitText":"/tmp/vnp-elsewhere/ACME.marasi","within":"[data-testid=new-project-hint]"},{"click":"[data-testid=new-project-create]"},
 {"waitText":"ACME","within":"[data-testid=home-project]","timeoutMs":20000}]}
```

`GET /service/status`'s `project` then reads `/private/tmp/vnp-elsewhere/ACME.marasi`.

A project another instance holds is refused (`409 project_already_open`, read as `project_locked`): the screen reads `The project is opened by another instance.`, lists `Open another project` with `Browse…`, and offers `Stay in <open project>`, `Try again` and `Open <picked>`. Stand in for the other instance with a second isolated service holding a project file: `MARASI_PASSWORD=<any> "$MARASI_VERIFY_CLI" --config-dir /tmp/<dir>/cfg service start --port 0 --control-address 127.0.0.1:0 --project /tmp/<dir>/locked.marasi`, and stop it afterwards with `service stop` against the same `--config-dir`. Proven:

```json
{"name":"locked","steps":[
 {"key":"cmd+alt+o"},{"waitText":"Projects","within":"[data-testid=projects]"},{"click":"input[placeholder=\"Filter by name or path\"]"},{"insert":"/private/tmp/<dir>/locked.marasi"},{"waitText":"Open path","within":"[data-testid=projects]"},{"key":"enter"},
 {"waitText":"The project is opened by another instance.","timeoutMs":20000},{"waitText":"Open another project"},
 {"text":"Details"},{"waitText":"project.opening_failed"},{"text":"Stay in scratchpad"},
 {"waitNoText":"opened by another instance"},{"waitText":"scratchpad","within":"[data-testid=home-project]"}]}
```

The service keeps the scratchpad open (`GET /service/status`). Not re-proven on 2026-12-04: on Linux the typed-path `Open path` row (Enter, or its `Open`) closed the manager with no `POST /project/open` and no opening screen, while `project open --path` of the same file is `409 Conflict`. Check Home's `Armory runs` figure first, since a stale `in progress` run (see [armory.md](armory.md)) may block the switch, and press `Refresh runs` on Armory before retrying.

While Checkpoint holds an item, `⌘⌥O` and `Open Project` open `Checkpoint has intercepted items` (`Forward or drop them to switch projects.`) instead of the picker, with `Open Checkpoint` (goes to `/checkpoint`) and `Cancel`; `⌘⌥O` closes it again. An item held after the picker opened refuses the open the same way (the project store reads `GET /checkpoint` before `POST /project/open`, because the service would wait instead), and the same modal shows; doctor refuses a drive while the picker is open, so that case is covered by `projectStore.test.js`. Hold one with intercept on (`POST /checkpoint/intercept {"intercept":true}` with the service password) and a background request through the proxy, then, from Home:

```json
{"name":"held-switch-open-checkpoint","steps":[
 {"key":"cmd+alt+o"},{"waitText":"Checkpoint has intercepted items"},{"waitText":"Forward or drop them to switch projects."},{"waitNoSelector":"[data-testid=projects]"},
 {"text":"Open Checkpoint"},{"waitText":"item 1 of 1"},{"waitNoText":"Checkpoint has intercepted items"}]}
```

After `Forward`, `⌘⌥O` opens `Projects` again.

## Drop and reconnect

When `/events` drops, the pages stay: a warning toast, `Lost connection to Local. Reconnecting…`, stays until the stream is back, and a banner over the page reads `Reconnecting to Local (attempt n). Your work stays where it is.` with `Retry now`. Attempts wait 1, 2, 4, 8, 16, then 30 s. On reconnect the toast gives way to `Reconnected to Local` (3 s); the same project resyncs every store in place, and another project (or a restarted service) loads in full after the unsaved-work prompt, remounting the pages.

Drop the stream by stopping the control listener: `"$MARASI_VERIFY_STATE_DIR"/bin/marasi --config-dir "$MARASI_VERIFY_STATE_DIR"/marasi service control stop`. Each attempt reaches the local instance through the linked CLI again, which turns a control listener back on at once, so the banner shows only for about a second. To watch it and the backoff, hold the CLI back from the app first: move `$MARASI_VERIFY_STATE_DIR/bin/marasi` to `marasi.real` and put a script there that exits 2 when `HOME` is the app's isolated home and otherwise runs `marasi.real "$@"`, so doctor and your own commands still work. Attempts then fail with `finding the Marasi CLI: cli_missing (): the Marasi CLI isn't installed…` (in `app.log` and the console): the app probes the CLI with `service status --json` first, and one that exits 2 doesn't answer like Marasi. Restore the link before `Retry now`. Requests sent through the proxy while disconnected show in the Pairs figure after the resync. Proven:

```json
{"name":"drop","steps":[{"waitText":"Lost connection to Local. Reconnecting…","timeoutMs":15000},{"waitText":"Reconnecting to Local (attempt 5)","timeoutMs":30000}]}
{"name":"retrynow","steps":[{"text":"Retry now"},{"waitText":"Reconnected to Local","timeoutMs":5000},{"waitNoText":"Lost connection to Local"},{"waitNoText":"Reconnecting to Local"},{"waitText":"3","within":"[data-figure=pairs] [data-testid=home-figure-value]"}]}
```

Run `retrynow` straight after restoring the CLI, inside the wait, or the scheduled attempt reconnects first and `Retry now` is gone. For the project change, run `"$MARASI_VERIFY_STATE_DIR"/bin/marasi.real --config-dir "$MARASI_VERIFY_STATE_DIR"/marasi project open --name acme` while held back, then reconnect and wait for `acme` in `[data-testid=home-project]`. With no unsaved work the prompt passes without a dialog; a declined prompt (`Load it` in the banner) is covered by `connectionStore.test.js`, since the server build has no dialogs.

## Gotchas

- Each verification launch picks its own free proxy port (`<proxy port>`, in `$MARASI_VERIFY_STATE_DIR/proxy-port`); an instance the app starts uses the app config's `default_port`, which launch sets to that port (the app falls back to a free port only when it is taken). The proxy belongs to the service process, never the app.
- The proxy itself answers the host `marasi`: `curl -x 127.0.0.1:<proxy port> http://marasi/cert` returns the CA certificate (`application/x-x509-ca-cert`), the URL the capture checklist shows. Download Certificate needs a native save dialog ([native.md](native.md)). Start Chrome opens an external process. Record and clean up anything those actions create.
- The Marasi menu keeps a closed `<dialog>` of the same labels. The driver's hit-test skips those copies; never target a label by `textContent`.
- Home's root and project name paint before the figures and listener status finish loading. Counts and scope refresh when Home mounts; the counts also follow captured traffic live (`traffic.request`, reread at most every 500 ms), and the listener updates live from the stream. Wait for the specific value.
- Shortcuts are gated by `frontend/src/lib/keybindings/gate.js`: unmodified keys never fire from inputs or editors; modified ones are dropped from form fields except on the routes in `FORM_FIELD_ROUTES` (`/ledger`, `/logbook`, `/launchpad`, `/settings`, `/cyberchef` and `/compass`) and the menu's own search field. An open modal (other than the WebSocket overlay) blocks all menu shortcuts, including global ones; the binding that opened the modal can still close it via `isModalToggle`. The WebSocket modal keeps its own contexts plus global.
