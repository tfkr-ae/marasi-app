// The start screen's Update for a remote whose Marasi is older than the CLI
// this app carries (CLIMismatch.svelte): the service updates itself to its
// channel's latest through the control API (stores/serviceUpdate.js), then
// restarts (connectionStore's RESTART, already confirmed by the click), and
// the reconnect loads the project. The event stream is closed while the
// first load waits, so the install's end is read by polling GET /update.

const POLL_MS = 1500;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Updates the service through `update` (the service update store: `state()`,
 * `check()`, `install()`, `load()`), then calls `restart()`. Reports
 * `onStep("installing" | "restarting")`. Resolves to `{ok: true}` or
 * `{ok: false, text}`.
 */
export async function updateThenRestart({
  update,
  restart,
  onStep = () => {},
  wait = sleep,
  timeoutMs = 10 * 60_000,
  now = () => Date.now(),
}) {
  let state = update.state();
  if (state.supported === false || state.development) return { ok: false, text: "This service can't update itself" };
  if (!state.available && !state.restartRequired) {
    const checked = await update.check();
    if (checked?.superseded) return { ok: false, text: "" };
    if (checked?.unsupported || checked?.development || checked?.kind === "development") {
      return { ok: false, text: "This service can't update itself" };
    }
    if (!checked?.ok) return { ok: false, text: checked?.error?.message || "Update check failed" };
    state = update.state();
    if (!state.available && !state.restartRequired) return { ok: false, text: "No newer Marasi to install" };
  }
  if (!state.restartRequired) {
    onStep("installing");
    const started = await update.install();
    if (started?.superseded) return { ok: false, text: "" };
    if (started?.upToDate) return { ok: false, text: "No newer Marasi to install" };
    if (!started?.ok) return { ok: false, text: started?.error?.message || "Update failed" };
  }
  const deadline = now() + timeoutMs;
  while (!update.state().restartRequired) {
    const install = update.state().install;
    if (install?.state === "failed") return { ok: false, text: install.message || "Update failed" };
    if (now() > deadline) return { ok: false, text: "The update is taking too long" };
    await wait(POLL_MS);
    const loaded = await update.load();
    if (loaded?.superseded) return { ok: false, text: "" };
  }
  onStep("restarting");
  restart();
  return { ok: true };
}
