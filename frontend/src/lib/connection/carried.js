// Desktop-only local Marasi CLI decision helpers:
// - Strict release/nightly version ordering for carried CLI upgrades
//   (matching update_version.go's DD.MM.YYYY[-suffix] and DD.MM.YYYY (nightly <sha>) formats)
// - Proactive carried-CLI upgrade detection and per-version dismissal persistence
// - Calm inline channel-mismatch detection (desktop app channel vs local service channel)
// - Install & restart orchestration (POST /service/restart when connected & supported,
//   falling back to Go's RestartLocalInstance otherwise)
import { toastError, toastSuccess } from "../toasts.js";
import { cliResultText, startFailed } from "./cli.js";

const VALID_CHANNELS = new Set(["release", "nightly"]);
const DATE_RE = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const HEX_COMMIT_RE = /^[0-9a-fA-F]{4,64}$/;

/** Parses an exact DD.MM.YYYY calendar date into a comparable UTC timestamp, or null. */
function parseReleaseDate(s) {
  const m = DATE_RE.exec(s);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const ts = Date.UTC(year, month - 1, day);
  const check = new Date(ts);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return ts;
}

/** Parses a release tag "DD.MM.YYYY[-suffix]", matching update_version.go. */
export function parseReleaseVersion(tag) {
  if (typeof tag !== "string" || !tag) return null;
  const dash = tag.indexOf("-");
  const datePart = dash === -1 ? tag : tag.slice(0, dash);
  const suffix = dash === -1 ? "" : tag.slice(dash + 1);
  if (dash !== -1 && suffix === "") return null;
  const date = parseReleaseDate(datePart);
  if (date === null) return null;
  return { date, suffix };
}

/** Compares two runs of digits as arbitrary-length integers. */
const compareDigits = (a, b) => Number(BigInt(a) - BigInt(b));

function nextChunk(s) {
  const digits = s[0] >= "0" && s[0] <= "9";
  let i = 1;
  while (i < s.length && (s[i] >= "0" && s[i] <= "9") === digits) i++;
  return [s.slice(0, i), s.slice(i), digits];
}

/** Natural comparison matching update_version.go's compareNatural ("2" < "10", "" < "1"). */
function compareNatural(a, b) {
  let ra = a;
  let rb = b;
  while (ra !== "" && rb !== "") {
    const [aChunk, aRest, aDigits] = nextChunk(ra);
    const [bChunk, bRest, bDigits] = nextChunk(rb);
    const c =
      aDigits && bDigits ? compareDigits(aChunk, bChunk) : aChunk < bChunk ? -1 : aChunk > bChunk ? 1 : 0;
    if (c !== 0) return c;
    ra = aRest;
    rb = bRest;
  }
  if (ra === rb) return 0;
  return ra === "" ? -1 : 1;
}

/** Parses a nightly version string "DD.MM.YYYY (nightly <commit>)", matching update_version.go. */
export function parseNightlyVersion(s) {
  if (typeof s !== "string" || !s) return null;
  const sep = " (nightly ";
  const idx = s.indexOf(sep);
  if (idx === -1 || !s.endsWith(")")) return null;
  const datePart = s.slice(0, idx);
  const commit = s.slice(idx + sep.length, -1);
  if (!HEX_COMMIT_RE.test(commit)) return null;
  const date = parseReleaseDate(datePart);
  if (date === null) return null;
  return { date, commit };
}

/** Whether two git commit hashes name the same commit (case-insensitive prefix match). */
function sameCommit(a, b) {
  const la = a.toLowerCase();
  const lb = b.toLowerCase();
  return la.startsWith(lb) || lb.startsWith(la);
}

/**
 * Reports whether the carried CLI is strictly newer than the installed local CLI
 * on the same non-dev channel (`release` or `nightly`).
 *
 * - Release: strictly later date, or same date with a naturally greater suffix.
 * - Nightly: distinct commit and strictly later date, or on the same day a later
 *   commit time (`committed`, RFC 3339 from the build info). Without both times
 *   the order is unknown, so never risk prompting a downgrade.
 */
export function isCarriedNewer(carried, cli) {
  if (!carried?.available || !cli?.found) return false;
  if (!VALID_CHANNELS.has(carried.channel) || carried.channel !== cli.channel) return false;

  if (carried.channel === "release") {
    const c = parseReleaseVersion(carried.version);
    const l = parseReleaseVersion(cli.version);
    if (!c || !l) return false;
    if (c.date !== l.date) return c.date > l.date;
    return compareNatural(c.suffix, l.suffix) > 0;
  }

  const c = parseNightlyVersion(carried.version);
  const l = parseNightlyVersion(cli.version);
  if (!c || !l) return false;
  if (sameCommit(c.commit, l.commit)) return false;
  if (c.date !== l.date) return c.date > l.date;
  return Date.parse(carried.committed) > Date.parse(cli.committed);
}

/** Whether `carried` and `cli` are different nightlies of one day whose order isn't known. */
function unorderedNightlies(carried, cli) {
  const c = parseNightlyVersion(carried.version);
  const l = parseNightlyVersion(cli.version);
  if (!c || !l || c.date !== l.date || sameCommit(c.commit, l.commit)) return false;
  return Number.isNaN(Date.parse(carried.committed) - Date.parse(cli.committed));
}

/** localStorage key recording the carried CLI version the user dismissed. */
export const CARRIED_DISMISSED_KEY = "marasi.carriedCli.dismissedVersion";

/** Reads the dismissed carried-CLI version, or null when unset/unavailable. */
export function readDismissedCarriedVersion(storage) {
  try {
    return (storage === undefined ? globalThis.localStorage : storage).getItem(CARRIED_DISMISSED_KEY) || null;
  } catch {
    return null;
  }
}

/** Persists the dismissed carried-CLI version. */
export function writeDismissedCarriedVersion(version, storage) {
  try {
    (storage === undefined ? globalThis.localStorage : storage).setItem(CARRIED_DISMISSED_KEY, String(version));
  } catch {
    // Ignore storage errors (private mode, test environments).
  }
}

/**
 * Proactive carried-CLI upgrade prompt for the active connection, or null when
 * suppressed. Triggers ONLY on desktop, on a connected local connection, when
 * the build carries a strictly newer same-channel CLI for a non-dev local CLI
 * and non-dev service, `restartRequired` is false, and this carried version has
 * not been dismissed.
 */
export function proactiveCarriedUpgrade({
  mobile = false,
  connectionState = null,
  updateState = null,
  carried = null,
  cli = null,
  dismissedVersion = null,
} = {}) {
  if (mobile) return null;
  if (connectionState?.phase !== "connected") return null;
  if (connectionState?.connection?.kind !== "local") return null;
  if (connectionState?.restarting) return null;
  if (connectionState?.restartRequired || updateState?.restartRequired) return null;
  if (connectionState?.version === "dev" || updateState?.development) return null;
  if (!isCarriedNewer(carried, cli)) return null;

  const serviceChannel = updateState?.channel || connectionState?.channel || null;
  if (serviceChannel && serviceChannel !== carried.channel) return null;

  const activeVersion = connectionState?.version || updateState?.installed?.version || null;
  if (activeVersion) {
    const activeChannel =
      connectionState?.channel || updateState?.installed?.channel || serviceChannel || carried.channel;
    if (!isCarriedNewer(carried, {
      found: true,
      version: activeVersion,
      channel: activeChannel,
      committed: activeVersion === cli.version ? cli.committed : undefined,
    })) {
      return null;
    }
  }

  if (dismissedVersion && dismissedVersion === carried.version) return null;
  return { version: carried.version, channel: carried.channel };
}

/**
 * The start screen's version check, before the first load: the running
 * service (`status.version`, `status.channel` from GET /service/status, and
 * `status.committed` where the installed CLI is that version)
 * differs from the Marasi release this build was made with (`carried`, Go's
 * BuiltWithMarasi: the carried CLI's, or on iOS and Android, which carry
 * none, its recorded version). Returns `{running, carried, channel, remote,
 * canInstall, canUpdate}` or null. Never flags a dev build on either side,
 * nor a service strictly newer on that release's own channel (a
 * self-updated service; installing would downgrade it). A local service
 * takes the carried CLI when this platform carries it (`installable`, Go's
 * CarriedCLI().available: Install), unless the two are nightlies of one day
 * in an unknown order, where Install could downgrade it and leave data the
 * older CLI can't open; a remote can only update itself to its
 * channel's latest (`canUpdate`: it is older on that channel).
 */
export function serviceCLIMismatch({ connection = null, status = null, carried = null, installable = false } = {}) {
  const kind = connection?.kind;
  if (kind !== "local" && kind !== "remote") return null;
  if (!carried?.available || !carried.version || carried.version === "dev") return null;
  const running = status?.version;
  if (!running || running === "dev") return null;
  const runningChannel = status?.channel || null;
  if (running === carried.version && (!runningChannel || runningChannel === carried.channel)) return null;
  const service = { available: true, found: true, version: running, channel: runningChannel ?? carried.channel, committed: status.committed };
  if (isCarriedNewer(service, { ...carried, found: true })) return null;
  const remote = kind === "remote";
  return {
    running,
    carried: carried.version,
    channel: carried.channel,
    remote,
    canInstall: !remote && !!installable && !unorderedNightlies(carried, service),
    canUpdate: remote && isCarriedNewer(carried, service),
  };
}

/**
 * serviceCLIMismatch for a local instance the installed CLI (`cli`, Go's
 * LocateCLI) couldn't start: such a CLI may be too old for the data a newer
 * one migrated. Null unless the start failed and the carried CLI can replace it.
 */
export function failedStartMismatch({ connectionState = null, cli = null, carried = null } = {}) {
  if (connectionState?.phase !== "failed" || connectionState.connection?.kind !== "local") return null;
  if (!startFailed(connectionState.error) || !cli?.found) return null;
  const mismatch = serviceCLIMismatch({ connection: connectionState.connection, status: cli, carried, installable: true });
  return mismatch?.canInstall ? mismatch : null;
}

/**
 * Calm inline channel-mismatch notice for desktop local connections when the
 * desktop app's build channel differs from the connected non-dev local
 * service's channel, or null otherwise.
 */
export function localChannelMismatch({
  mobile = false,
  connectionState = null,
  updateState = null,
  appChannel = "",
} = {}) {
  if (mobile) return null;
  if (connectionState?.phase !== "connected") return null;
  if (connectionState?.connection?.kind !== "local") return null;
  if (!VALID_CHANNELS.has(appChannel)) return null;
  if (updateState?.supported === false || updateState?.loaded === false) return null;
  if (updateState?.development || connectionState?.version === "dev") return null;

  const serviceChannel = updateState?.channel || connectionState?.channel || null;
  if (!VALID_CHANNELS.has(serviceChannel)) return null;
  if (appChannel === serviceChannel) return null;
  return { appChannel, serviceChannel };
}

/**
 * Installs the carried CLI offline, refreshes local CLI state, and restarts the
 * local instance: using POST /service/restart (with its guards & held-items
 * handling) when the active local connection is connected and supports restart,
 * falling back to Go's RestartLocalInstance otherwise.
 */
export async function applyCarriedCLI({
  installCarried,
  refreshCLI = null,
  connectionState = null,
  connectionId = "local",
  isActive = true,
  instanceRunning = false,
  reinstall = false,
  restartService = null,
  restartLocal = null,
  retryConnection = null,
}) {
  const result = await installCarried();
  const text = cliResultText(result, { fromApp: true, reinstall });
  if (result.outcome === "failed") {
    return { ok: false, text };
  }
  await refreshCLI?.(result.cli?.found ? result.cli : null);

  if (isActive && connectionState?.connection?.kind === "local") {
    const targetId = connectionState.connection.id || connectionId;
    if (connectionState.phase === "connected" && connectionState.restartSupported !== false && restartService) {
      restartService();
    } else if (connectionState.phase !== "stopped" && restartLocal) {
      await restartLocal(targetId);
      retryConnection?.();
    }
  } else if (!isActive && instanceRunning && restartLocal) {
    await restartLocal(connectionId);
  }

  return { ok: true, text };
}

/**
 * Shared carried-CLI install + toast orchestration for ConnectionBanner and
 * ConnectionDetail: triggers the install outcome toast and routes thrown errors
 * through `toastError` (never showing raw error strings or superseded failures).
 */
export async function runCarriedInstall({ installCarried, toastStore, ...options }) {
  try {
    const outcome = await installCarried(options);
    if (outcome?.text) {
      if (outcome.ok) toastSuccess(toastStore, outcome.text);
      else toastError(toastStore, outcome.text);
    }
    return outcome;
  } catch (err) {
    toastError(toastStore, "Carried CLI install failed", err);
    return null;
  }
}
