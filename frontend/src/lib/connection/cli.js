// How the Marasi CLI setup (CLISetup.svelte) and Local's Connection details
// (ConnectionDetail.svelte) read Go's CLI results (cli_locate.go,
// cli_install.go, cli_carried.go).
import { codeCause, codeIDs } from "../errorCodes.js";

/** Whether a connection error is the CLI missing (`cli_missing`). */
export const cliMissing = (error) => codeIDs(error, "cli_missing") !== null;

/**
 * Whether to open the Connections modal with the CLI setup: the connection
 * failed for want of the CLI, and the setup hasn't opened for this failure.
 */
export const shouldOfferCLISetup = (state, offered) =>
  !offered && state.phase === "failed" && cliMissing(state.error);

/** The toast for an InstallCLI or InstallCarriedCLI result. */
export function cliResultText(result, { fromApp = false, reinstall = false } = {}) {
  switch (result.outcome) {
    case "installed": {
      const verb = reinstall ? "reinstalled" : "installed";
      return fromApp ? `Marasi CLI ${result.version} ${verb} from app` : `Marasi CLI ${result.version} ${verb}`;
    }
    default:
      return result.failure?.reason ?? "Install failed";
  }
}

/**
 * Whether Connections offers the CLI this build carries (Go's CarriedCLI)
 * alongside the one found (LocateCLI): shown whenever the build carries one
 * and a local CLI is found, including when versions match so a researcher can
 * reinstall offline from this app.
 */
export const offersCarriedCLI = (carried, cli) => Boolean(carried?.available && cli?.found);

/** Whether the carried CLI matches the located CLI's version and channel. */
export const carriedMatchesCLI = (carried, cli) =>
  Boolean(carried?.available && cli?.found && carried.version === cli.version && carried.channel === cli.channel);

/** Formats a version with its build channel unless the version already names it. */
export function versionWithChannel(version, channel) {
  const hasChannel = channel && version.toLowerCase().includes(`(${channel.toLowerCase()}`);
  return channel && !hasChannel ? `${version} (${channel})` : version;
}

/**
 * Presentation model for the Carried CLI row in Local's setup disclosure,
 * or null when hidden.
 */
export function carriedCLIRow(carried, cli) {
  if (!offersCarriedCLI(carried, cli)) return null;
  const reinstall = carriedMatchesCLI(carried, cli);
  const versionLabel = versionWithChannel(carried.version ?? "", carried.channel ?? "");
  return {
    reinstall,
    detail: `${versionLabel} · included in app, offline`,
    label: reinstall ? "Reinstall & restart" : "Install & restart",
    busyLabel: reinstall ? "Reinstalling…" : "Installing…",
  };
}

const sources = { custom: "Custom path", installed: "Installed by Marasi", path: "PATH" };

/** Where the CLI was found. */
export const cliSourceLabel = (source) => sources[source] ?? source;

const progressSteps = {
  download: "Downloading…",
  verify: "Verifying…",
  extract: "Extracting…",
  install: "Installing…",
};

/**
 * What a running install says, from Go's latest cli-install-progress
 * ({step, received, total}); before the first event it is downloading.
 */
export const cliProgressText = (progress) => progressSteps[progress?.step] ?? progressSteps.download;

/** Whole-percent download progress (0–100, floored so 100 means complete), or undefined without a size. */
export const downloadPercent = (received, total) =>
  total > 0 ? Math.min(100, Math.max(0, Math.floor((received * 100) / total))) : undefined;

/**
 * The download's progress bar value (0–100), or undefined, an indeterminate
 * bar, when the size is unknown or the install is past the download.
 */
export const cliProgressPercent = (progress) =>
  progress?.step === "download" ? downloadPercent(progress.received, progress.total) : undefined;

/**
 * The version an outdated local instance runs (`instance_outdated`, from
 * Go's ConnectLocal), or null when the error isn't that.
 */
export function outdatedVersion(error) {
  const cause = codeCause(error, "instance_outdated");
  if (cause === null) return null;
  return /^Marasi (.+) is running, older than/.exec(cause)?.[1] ?? "";
}

/** Whether the local instance wasn't running and couldn't start (`instance_start_failed`). */
export const startFailed = (error) => codeIDs(error, "instance_start_failed") !== null;

/** A connection's error as shown: without the start failure's code. */
export const connectionErrorText = (error) => String(error ?? "").replace("instance_start_failed: ", "");
