# Updates

How the app checks for, downloads, verifies, installs and relaunches into an update, and which strings must match between Go, the frontend and the release workflows. Names are functions, types and files, so search for them. The `update.go` file comment lists what each `update_*.go` file holds.

## Order

1. **Check.** `CheckForUpdate` (the menu action and Settings), `SetUpdateChannel` and the `startUpdateChecks` schedule all run `checkForUpdate`. `findUpdate` picks `findReleaseUpdate` or `findNightlyUpdate` by `updateChannel`, reading GitHub through `releases`. A new update is sent as `update-available`.
2. **Download and verify.** `InstallUpdate` and `ReinstallLatestRelease` call `startInstall`, which runs `install`. `install` checks the signature on `checksums.txt` (`verifyChecksums`) before the build downloads, then compares the build's hash. Progress is sent as `update-progress`.
3. **Install.** The `platformInstaller` from `defaultInstaller` stages the build beside the running one and swaps it in. Each OS has its own `update_platform_<goos>.go`. On macOS, a Marasi.app that Gatekeeper translocated (opened straight from Downloads) installs into the bundle it was translocated from (`bundleInstaller.locate`, `translocationOriginal`). `finishInstall` sends `update-installed` or `update-failed`.
4. **Relaunch.** `RestartToUpdate` saves the open windows (`saveOpenWindows`, so the relaunch reopens every one; `project-open.md`, "Restoring windows"), sets `App.restarting` and quits, which `shouldQuit` lets through without asking. `ServiceShutdown` calls `relaunchIfRestarting` last. The next start removes the leftovers (`removeUpdateLeftovers`).

**Single instance.** The desktop app runs Wails' `SingleInstance` lock (`App.singleInstance` in `single_instance.go`, id `com.wails.marasi-app`; not on mobile or in the server build). A second launch hands its arguments to the running copy, which brings the window used last to the front (`secondLaunch`; `windowUsedLast` in `window_seam.go`), and exits with code 0. The lock goes only when the old process exits (Windows mutex handle, Linux D-Bus name) or at the very end of its shutdown (macOS `flock`), after `ServiceShutdown` has already relaunched. So the relaunch passes `--relaunch-after=<pid>` (`relaunchArgsFor`, through `platformInstaller.relaunch` to `startDetached` or `open -n … --args`), and the new build's `main` waits for that process to exit (`waitForPreviousCopy`, `relaunch_wait*.go`) before `application.New` takes the lock. It gives up after `previousCopyTimeout` (30s) and starts anyway, which then hands off to the old copy if it is somehow still running.

**Not this updater.** Connected Marasi services (local and remote, desktop and mobile) check for, install, cancel, change channels, reinstall, and restart their own binary through Marasi's control API (`/update/*`, `/service/restart`) and live `update.available`, `.progress`, `.installed` and `.failed` events, managed in Connections (`stores/serviceUpdateStore.js`, `ConnectionDetail.svelte`, `ConnectionBanner.svelte`; see `marasi-service.md`).

The updater uses its own HTTP client (`updateHTTPClient`), which honours the system proxy but never sends through the local instance's proxy listener (`isMarasiListener` reads it from `service status` through `localProxyListener`).

## Frontend

`frontend/src/stores/updateStore.js` calls the bindings and holds `updateState`. `frontend/src/lib/updates.js` holds the logic and the text, and `UpdateModal.svelte` draws the panel. `+layout.svelte` subscribes to the four events by name. Remove each one in the same cleanup. Before the first load the start screen offers the same check and panel (`startupUpdateAction` in `lib/connection/status.js`; `project-open.md`, "Startup order"), where the panel's Channel is plain text, since Settings isn't reachable. The menu action is `global.check-for-updates` in the keybinding catalog (see `keybindings-and-menus.md`). `Settings → Updates` (`routes/settings/+page.svelte`, desktop-only via `MOBILE_HIDDEN_SECTIONS`) is exclusively for Marasi App updates (channel, status/check, check automatically, latest release reinstall) with no Marasi CLI or service-update rows.

## Strings that must match

Changing one of these means changing the others:

- **Event names:** the constants in `update.go` and `update_install.go`, and the `on` names in `+layout.svelte`.
- **Asset names:** each `defaultInstaller`, the `asset` matrix in `.github/workflows/build.yml`, and the checksum and upload lists in `release.yml` and `nightly.yml`. The builds take their file names from `APP_NAME` in `Taskfile.yml` (`bin/marasi-app`, `bin/marasi-app.exe`, `bin/marasi-app.app`), and `build.yml` signs and zips `bin/marasi-app.app` into `marasi-app.app.zip`.
- **Version formats:** `parseReleaseVersion` and the `release.yml` tag pattern, and `parseNightlyVersion` and `nightlyCommit` and the nightly release title and notes in `nightly.yml`.
- **Build identity:** the `build_info.go` variables, including the public signing key. `build.yml` sets `CHANNEL`, `VERSION` and `SIGNING_PUBLIC_KEY` in the environment, and `LDFLAGS_X` in `build/darwin`, `build/windows` and `build/linux/Taskfile.yml` turns them into `-X` flags. A development build has no channel, so it cannot check or install.
- **Failure kinds and steps:** `UpdateFailureKind` and `InstallStep` in Go, and `failureTitles` and the step ids in `updates.js`.

## Test builds

To build a branch or commit without publishing, run the build workflow by hand:

```sh
gh workflow run build.yml --ref <branch> -f channel=nightly
```

`--ref` picks the branch whose `build.yml` runs and, without `-f ref=<commit>`, the commit it builds. `-f version=…` and `-f marasi_ref=…` are optional. The run builds every platform, then signs, notarizes and staples the macOS bundle, as a nightly does. It has only read access, so it creates no release, tag or nightly. The assets are the run's workflow artifacts, which no updater reads: `gh run download <run-id>`. The checksums are not signed, because that happens in the publishing jobs.

## Decisions

- [Updates are verified against a signing key built into the app](../../adr/2026-10-17-updates-are-signed-with-an-embedded-key.md)
- [Switching channel never installs an older build on its own](../../adr/2026-10-17-switching-channel-never-downgrades.md)
- [Connected services update through the control API](../../adr/2026-11-24-connected-services-update-through-the-control-api.md)
