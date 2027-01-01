// How a connection's phase reads in the rail tile and the Connections modal.
// Phases are the connection store's (stores/createConnectionStore.js); a new
// phase adds its label and tone here.

import { projectName } from "../openProgress.js";
import { showsUpdateIndicator } from "../updates.js";
import { cliMissing } from "./cli.js";

const labels = {
  idle: "Not connected",
  starting: "Starting",
  connecting: "Connecting",
  connected: "Connected",
  reconnecting: "Reconnecting",
  "project-changed": "Project changed",
  failed: "Couldn't connect",
  "auth-failed": "Password refused",
  stopped: "Stopped",
  unpaired: "Not paired",
};

// A machine with no Marasi CLI yet: a step to do, not a failed connection.
const notInstalled = (phase, error) => phase === "failed" && cliMissing(error);

/** The status text for `phase`, with the connection's `error` when it failed. */
export const phaseLabel = (phase, error = null) => (notInstalled(phase, error) ? "Not installed" : (labels[phase] ?? phase));

const amber = ["starting", "connecting", "reconnecting", "project-changed"];

/** The status dot's colour class for `phase`, with its `error` as phaseLabel. */
export function phaseTone(phase, error = null) {
  if (notInstalled(phase, error)) return "bg-surface-400";
  if (phase === "connected") return "bg-success-500";
  if (amber.includes(phase)) return "bg-warning-500";
  if (phase === "idle" || phase === "stopped" || phase === "unpaired") return "bg-surface-400";
  return "bg-error-500";
}

/** Where a connection's service runs, under its name. */
export const whereText = (connection) =>
  connection.kind === "local" ? "This machine" : (connection.url?.replace(/^https?:\/\//, "") ?? "");

/**
 * Whether the native file picker shows: a remote's projects live on its
 * host, so they open from the service's list or a typed path.
 */
export const filePickerShown = (connection) => connection.kind === "local";

/**
 * Whether the pages stay visible but dimmed and inert (+layout.svelte): the
 * service has another project open than they show, or Marasi is stopped.
 */
export const pagesHeld = (phase) => phase === "project-changed" || phase === "stopped";

/**
 * What the start screen says while the app reaches the active connection,
 * before the first project loads: a remote or a named local connection by
 * its name, Local as Marasi.
 */
export function startupText({ phase, connection, project = null, error = null, loadFailed = false, cliMismatch = null }) {
  if (notInstalled(phase, error)) return "Marasi CLI not found";
  const reaching = reachingText({ phase, connection });
  if (reaching) return reaching;
  const text = {
    idle: "Starting…",
    connected: cliMismatch ? "Marasi version mismatch" : "Loading project…",
    failed: loadFailed ? `Couldn't load ${project ? projectName(project) : "the project"}` : `Couldn't reach ${startupName(connection)}`,
    "auth-failed": phaseLabel("auth-failed"),
    unpaired: "Pair with Marasi on your computer to start",
  };
  return text[phase] ?? null;
}

const isNamed = (connection) => connection.kind === "remote" || connection.id !== "local";
const startupName = (connection) => (isNamed(connection) ? connection.name : "Marasi");

/**
 * What the start screen and the switch banner say while the app reaches a
 * connection (starting or connecting), or null in any other phase. Only
 * Local starts as "Starting Marasi…".
 */
export function reachingText({ phase, connection }) {
  const name = startupName(connection);
  if (phase === "starting") return isNamed(connection) ? `Connecting to ${name}…` : "Starting Marasi…";
  if (phase === "connecting") return `Connecting to ${name}…`;
  return null;
}

/**
 * Why an added connection's Remove is off, or null when it is on: the
 * active connection waits for a switch away, and a local one whose run the
 * app owns (Go's OwnsRun) for a stop, since a removed connection's run
 * would keep running past quit.
 */
export function removeBlock({ isActive, ownedRun }) {
  if (isActive) return "Switch away first";
  if (ownedRun) return "Stop it first";
  return null;
}

const switchable = ["starting", "connecting", "connected", "failed", "auth-failed", "unpaired"];

/**
 * Whether the start screen offers Connections…: while the app is still
 * reaching the service or loading its project, and after it fails, so the
 * researcher can switch without waiting for a timeout.
 */
export const startupOffersConnections = (phase) => switchable.includes(phase);

/** How long the start screen waits on a first load before it offers Retry. */
export const SLOW_LOAD_MS = 15_000;

/**
 * Whether the start screen offers Retry: after a failure, and once the
 * first load has taken `slow` (SLOW_LOAD_MS), since a read may never answer.
 */
export const startupOffersRetry = ({ phase, cliMismatch = null }, slow) =>
  phase === "failed" || (phase === "connected" && slow && !cliMismatch);

/**
 * Whether the start screen offers Switch project…: once the service has
 * been reached and loading its project failed (`loadFailed`) or has taken
 * `slow` (SLOW_LOAD_MS), so the researcher can open another project on the
 * running service.
 */
export const startupOffersProjectSwitch = ({ phase, loadFailed = false, cliMismatch = null }, slow = false) =>
  (phase === "failed" && Boolean(loadFailed)) || (phase === "connected" && Boolean(slow) && !cliMismatch);

/**
 * Whether the start screen offers Continue with <project>: loading the
 * service's project failed, so the researcher can enter it with what did
 * load (a store whose read the service doesn't answer stays empty).
 */
export const startupOffersContinue = ({ phase, loadFailed = false, project = null }) =>
  phase === "failed" && Boolean(loadFailed) && Boolean(project);

/**
 * What the start screen offers for the app's own update, which needs no
 * connection: "open" (the update panel) once an update is known, "check"
 * when the app is stuck before its first load, or null. Never on a phone or
 * in a development build, which don't update themselves.
 */
export function startupUpdateAction({ phase, cliMismatch = null }, updateState, { slow = false, mobile = false } = {}) {
  if (mobile || !updateState || updateState.Status === "unavailable") return null;
  if (showsUpdateIndicator(updateState)) return "open";
  const stuck = phase === "failed" || phase === "auth-failed" || (phase === "connected" && (slow || Boolean(cliMismatch)));
  return stuck ? "check" : null;
}

/**
 * What the opening screen offers for the app's own update when a project
 * requires a newer Marasi: "open" (the update panel) once an update is known,
 * "check" otherwise, or null on mobile / development builds.
 */
export function openingUpdateAction(updateState, { mobile = false } = {}) {
  if (mobile || !updateState || updateState.Status === "unavailable") return null;
  return showsUpdateIndicator(updateState) ? "open" : "check";
}
