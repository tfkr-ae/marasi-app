// The connected service's own update: the Marasi binary the service runs
// checking for, installing, cancelling, changing channel, and reinstalling via
// the control API (/update, /update/check, /update/install, DELETE /update/install,
// PUT /update/channel, POST /update/reinstall) and live update.* SSE events.
// This is not the app's update (updateStore.js) nor the desktop app's carried
// CLI. It follows the active connection: switching connections clears it
// immediately and supersedes any in-flight calls.
import { get, writable } from "svelte/store";
import { isSuperseded, serviceErrorMessage } from "../lib/service/errors.js";
import { toUpdateEvent } from "./serviceUpdateApi.js";
import { toastSettings } from "../lib/toasts.js";

/** The events this store follows. */
export const SERVICE_UPDATE_EVENTS = ["update.available", "update.progress", "update.installed", "update.failed"];

const isUpdatesUnavailable = (err) =>
  err?.status === 404 || err?.status === 501 || err?.code === "updates_unavailable";

const isDevBuildError = (err) => err?.code === "development_build";

function failedInstall({ version = "", kind = "", step = "", message = "", page = "" }, installPath = "") {
  if (kind === "cancelled") return { install: null, error: null };
  const isPermissions = kind === "permissions";
  return {
    install: { state: "failed", version, step, message },
    error: {
      code: isPermissions ? "install_path_not_writable" : (kind || "install_failed"),
      message: message || "Update failed",
      page,
      installPath: isPermissions ? installPath : "",
    },
  };
}

function parseSnapshotInstall(raw, installPath) {
  if (!raw || !raw.state || raw.state === "idle") return { install: null, error: null };
  if (raw.state === "running") {
    return {
      install: {
        state: "running",
        version: raw.version ?? "",
        step: raw.step || "download",
        received: raw.received ?? 0,
        total: raw.total ?? 0,
        joined: true,
      },
      error: null,
    };
  }
  if (raw.state === "installed") {
    return {
      install: {
        state: "installed",
        version: raw.version ?? "",
        installPath: installPath ?? "",
      },
      error: null,
    };
  }
  if (raw.state === "failed") {
    const err = raw.error ?? {};
    return failedInstall(
      {
        version: raw.version ?? "",
        kind: err.kind ?? "",
        step: err.step ?? raw.step ?? "",
        message: err.message ?? "",
        page: err.page ?? "",
      },
      installPath ?? "",
    );
  }
  return { install: null, error: null };
}

const initial = () => ({
  loaded: false,
  supported: true,
  development: false,
  installed: null,
  channel: null,
  installPath: "",
  restartRequired: false,
  // Bumped whenever a live install completes so a dismissed restart banner resurfaces.
  installedSeq: 0,
  // The newest build the service found: {version, channel, notes, page}, or null.
  available: null,
  // The running or last install: {state: "running", version, step, received, total, joined},
  // {state: "installed", version, installPath} or {state: "failed", version, step, message}, or null.
  install: null,
  checking: false,
  switchingChannel: false,
  startingInstall: false,
  cancelling: false,
  error: null,
});

export function createServiceUpdateStore(api = null) {
  const store = writable(initial());
  let epoch = 0;

  const set = (patch) => store.update((s) => ({ ...s, ...patch }));

  function applySnapshot(snapshot, { preserveRunning = false } = {}) {
    const prev = get(store);
    const installPath = snapshot?.installPath || prev.installPath || "";
    const available = snapshot?.available ?? null;
    const development = Boolean(snapshot?.development);
    const installed = snapshot?.installed ?? prev.installed;
    const channel = snapshot?.channel ?? snapshot?.installed?.channel ?? null;
    const parsed = parseSnapshotInstall(snapshot?.install, installPath);
    const restartRequired = Boolean(snapshot?.restartRequired) || parsed.install?.state === "installed";
    const completedRunningInstall = prev.install?.state === "running" && restartRequired;

    let install = parsed.install;
    let error = restartRequired ? null : parsed.error;
    if (preserveRunning && !install && prev.install?.state === "running") {
      install = prev.install;
    }

    store.update((s) => ({
      ...s,
      loaded: true,
      supported: true,
      development,
      installed,
      channel,
      installPath,
      restartRequired,
      installedSeq: completedRunningInstall ? s.installedSeq + 1 : s.installedSeq,
      available: restartRequired ? null : available,
      install,
      error,
    }));
  }

  function boundCall() {
    const myEpoch = epoch;
    const link = api?.bind?.();
    const live = () => myEpoch === epoch && (link?.live?.() ?? true);
    return { link, live };
  }

  function quietRefusal(err, live, idle = {}) {
    if (isSuperseded(err) || !live()) return { ok: false, superseded: true };
    if (isUpdatesUnavailable(err)) {
      set({ loaded: true, supported: false, error: null, ...idle });
      return { ok: false, unsupported: true };
    }
    if (isDevBuildError(err)) {
      set({ loaded: true, development: true, error: null, ...idle });
      return { ok: false, development: true };
    }
    return null;
  }

  const handlers = {
    "update.available": (available) =>
      store.update((s) => ({
        ...s,
        available,
      })),
    "update.progress": (e) =>
      store.update((s) => ({
        ...s,
        startingInstall: false,
        restartRequired: false,
        error: null,
        install: {
          state: "running",
          version: e.version ?? s.install?.version ?? s.available?.version ?? "",
          step: e.step || "download",
          received: e.received ?? 0,
          total: e.total ?? 0,
          joined: Boolean(s.install?.joined),
        },
      })),
    "update.installed": (e) =>
      store.update((s) => ({
        ...s,
        startingInstall: false,
        cancelling: false,
        restartRequired: true,
        installedSeq: s.installedSeq + 1,
        available: null,
        error: null,
        installPath: e.installPath ?? s.installPath,
        install: {
          state: "installed",
          version: e.version ?? s.install?.version ?? s.available?.version ?? "",
          installPath: e.installPath ?? s.installPath ?? "",
        },
      })),
    "update.failed": (e) =>
      store.update((s) => ({
        ...s,
        startingInstall: false,
        cancelling: false,
        ...failedInstall(
          {
            version: e.version ?? s.install?.version ?? s.available?.version ?? "",
            kind: e.kind ?? "",
            step: e.step ?? "",
            message: e.message ?? "",
            page: e.page || s.available?.page || "",
          },
          s.installPath ?? "",
        ),
      })),
  };

  async function load() {
    const { link, live } = boundCall();
    try {
      const body = await api.getUpdate(link);
      if (!live()) return { ok: false, superseded: true };
      applySnapshot(body);
      return { ok: true };
    } catch (err) {
      const quiet = quietRefusal(err, live);
      if (quiet) return quiet;
      return { ok: false, error: err };
    }
  }

  async function check() {
    const { link, live } = boundCall();
    set({ checking: true, error: null });
    try {
      const body = await api.checkUpdate(link);
      if (!live()) return { ok: false, superseded: true };
      applySnapshot(body, { preserveRunning: true });
      const checkError = body?.checkError || "";
      if (body?.development) {
        set({ checking: false, error: null });
        return { ok: true, kind: "development" };
      }
      if (checkError) {
        const error = { code: "check_failed", message: checkError, page: "", installPath: "" };
        set({ checking: false, error });
        return { ok: false, kind: "error", error };
      }
      const next = get(store);
      set({ checking: false });
      if (next.restartRequired) {
        return { ok: true, kind: "restart-required", version: next.install?.version ?? "" };
      }
      if (next.available) {
        return { ok: true, kind: "available", version: next.available.version, channel: next.available.channel };
      }
      return { ok: true, kind: "up-to-date", version: next.installed?.version ?? "", channel: next.channel ?? null };
    } catch (err) {
      const quiet = quietRefusal(err, live, { checking: false });
      if (quiet) return quiet;
      const message = serviceErrorMessage(err, "Update check failed");
      const error = {
        code: err?.code || "check_failed",
        message,
        page: err?.details?.page ?? "",
        installPath: err?.details?.installPath ?? "",
      };
      set({ checking: false, error });
      return { ok: false, kind: "error", error };
    }
  }

  const stepRank = { download: 0, verify: 1, install: 2 };

  async function startInstall(run, { reinstall: isReinstall = false } = {}) {
    const { link, live } = boundCall();
    set({ startingInstall: true, error: null });
    try {
      const body = await run(link);
      if (!live()) return { ok: false, superseded: true };
      const joined = Boolean(body?.joined);
      store.update((s) => {
        const installPath = body?.installPath || s.installPath;
        const completedDuringCall = isReinstall
          ? !s.startingInstall && s.install?.state === "installed"
          : s.restartRequired || s.install?.state === "installed";
        if (completedDuringCall) {
          return { ...s, startingInstall: false, installPath };
        }
        const incoming = body?.install;
        const incomingStep = incoming?.step || "download";
        const incomingReceived = incoming?.received ?? 0;
        const incomingTotal = incoming?.total ?? 0;
        // Preserve more advanced SSE progress if it arrived before the 202 body.
        const current = s.install?.state === "running" ? s.install : null;
        const keepCurrent =
          current &&
          ((stepRank[current.step] ?? 0) > (stepRank[incomingStep] ?? 0) ||
            (current.step === incomingStep && current.received > incomingReceived));
        const fallbackVersion = isReinstall ? "" : (s.available?.version || "");
        const nextInstall = keepCurrent
          ? { ...current, joined: current.joined || joined }
          : {
              state: "running",
              version: incoming?.version || fallbackVersion,
              step: incomingStep,
              received: incomingReceived,
              total: incomingTotal,
              joined,
            };
        return {
          ...s,
          startingInstall: false,
          restartRequired: false,
          installPath,
          error: null,
          install: nextInstall,
        };
      });
      return { ok: true, joined };
    } catch (err) {
      const quiet = quietRefusal(err, live, { startingInstall: false });
      if (quiet) return quiet;
      if (!isReinstall && err?.code === "already_installed") {
        store.update((s) => ({
          ...s,
          startingInstall: false,
          restartRequired: true,
          available: null,
          error: null,
          install:
            s.install?.state === "installed"
              ? s.install
              : { state: "installed", version: s.available?.version ?? "", installPath: s.installPath },
        }));
        return { ok: true };
      }
      if (err?.code === "update_in_progress") {
        try {
          const snap = await api.getUpdate(link);
          if (!live()) return { ok: false, superseded: true };
          if (snap?.install?.state === "running" || snap?.restartRequired) {
            applySnapshot(snap);
            set({ startingInstall: false });
            return { ok: true, joined: true };
          }
        } catch (snapErr) {
          if (isSuperseded(snapErr) || !live()) return { ok: false, superseded: true };
        }
        const instance = err?.details?.instance;
        if (instance) {
          const message = serviceErrorMessage(err, `Another instance (${instance}) is installing an update`);
          const error = { code: "update_in_progress", message, page: "", installPath: "" };
          set({ startingInstall: false, error });
          return { ok: false, error };
        }
        store.update((s) => ({
          ...s,
          startingInstall: false,
          restartRequired: false,
          error: null,
          install: {
            state: "running",
            version: isReinstall ? "" : (s.available?.version ?? ""),
            step: "download",
            received: 0,
            total: 0,
            joined: true,
          },
        }));
        return { ok: true, joined: true };
      }
      if (!isReinstall && err?.code === "no_update") {
        store.update((s) => ({
          ...s,
          startingInstall: false,
          available: null,
          error: null,
        }));
        return { ok: true, upToDate: true };
      }
      const prev = get(store);
      const isPermissions = err?.code === "install_path_not_writable";
      const installPath = err?.details?.installPath || (isPermissions ? prev.installPath : "") || "";
      const page = err?.details?.page || (isReinstall ? "" : (prev.available?.page || ""));
      const fallback = isPermissions
        ? "Install path is not writable"
        : err?.code === "not_signed"
          ? "Build is not signed"
          : isReinstall
            ? "Reinstall failed"
            : "Update failed";
      const message = serviceErrorMessage(err, fallback);
      const error = { code: err?.code || "install_failed", message, page, installPath };
      if (isReinstall) {
        set({ startingInstall: false, error });
      } else {
        set({
          startingInstall: false,
          install: {
            state: "failed",
            version: prev.available?.version ?? "",
            step: isPermissions ? "install" : "",
            message,
          },
          error,
        });
      }
      return { ok: false, error };
    }
  }

  const install = () => startInstall(api.installUpdate, { reinstall: false });
  const reinstall = () => startInstall(api.reinstallUpdate, { reinstall: true });

  async function cancel() {
    const { link, live } = boundCall();
    set({ cancelling: true });
    try {
      await api.cancelInstall(link);
      if (!live()) return { ok: false, superseded: true };
      set({ cancelling: false, startingInstall: false, install: null, error: null });
      return { ok: true };
    } catch (err) {
      const quiet = quietRefusal(err, live, { cancelling: false });
      if (quiet) return quiet;
      if (err?.code === "install_not_cancellable" || err?.code === "no_install") {
        set({ cancelling: false });
        try {
          const snap = await api.getUpdate(link);
          if (!live()) return { ok: false, superseded: true };
          applySnapshot(snap);
        } catch (snapErr) {
          if (isSuperseded(snapErr) || !live()) return { ok: false, superseded: true };
        }
        return { ok: false };
      }
      const message = serviceErrorMessage(err, "Could not cancel update");
      const error = { code: err?.code || "cancel_failed", message, page: "", installPath: "" };
      set({ cancelling: false, error });
      return { ok: false, error };
    }
  }

  async function setChannel(channel) {
    const { link, live } = boundCall();
    set({ switchingChannel: true, error: null });
    try {
      const body = await api.setChannel(channel, link);
      if (!live()) return { ok: false, superseded: true };
      applySnapshot(body, { preserveRunning: true });
      const next = get(store);
      set({ switchingChannel: false });
      return { ok: true, channel: next.channel };
    } catch (err) {
      const quiet = quietRefusal(err, live, { switchingChannel: false });
      if (quiet) return quiet;
      const message = serviceErrorMessage(err, "Could not change update channel");
      const error = {
        code: err?.code || "channel_failed",
        message,
        page: err?.details?.page ?? "",
        installPath: err?.details?.installPath ?? "",
      };
      set({ switchingChannel: false, error });
      return { ok: false, error };
    }
  }

  return {
    subscribe: store.subscribe,
    load,
    check,
    setChannel,
    install,
    reinstall,
    cancel,
    /** Takes the service's `name` event with its data, normalizing at the boundary. */
    onEvent: (name, data) => handlers[name]?.(toUpdateEvent(name, data)),
    /** Clears any displayed update error without dropping an available update. */
    dismissError: () => set({ error: null }),
    /** Forgets the last service's update and supersedes in-flight calls. */
    clear: () => {
      epoch++;
      store.set(initial());
    },
  };
}

/**
 * Keeps `updateStore` synced with `connectionStore`: clears immediately on
 * connection switch, new session, stop, or run change, and fetches GET /update
 * whenever a connection enters `connected` or reconnects onto a new run.
 */
export function followConnection(connectionStore, updateStore, { waitForLoaded = false } = {}) {
  let prevId = null;
  let prevSession = null;
  let prevPhase = null;
  let prevRunId = null;
  let loadedForSession = false;

  return connectionStore.subscribe((state) => {
    const id = state.connection?.id ?? null;
    const session = state.session ?? 0;
    const phase = state.phase;
    const runId = state.runId ?? null;

    const switched = prevId !== null && (id !== prevId || session !== prevSession);
    const stopped = phase === "stopped" && prevPhase !== "stopped";
    const newRun = Boolean(prevRunId && runId && runId !== prevRunId);

    if (switched || stopped || newRun) {
      updateStore.clear();
      loadedForSession = false;
    }

    const enteredConnected = phase === "connected" && (prevPhase !== "connected" || switched || newRun);
    const runChangedWhileConnected = phase === "connected" && prevPhase === "connected" && runId !== prevRunId && runId !== null;
    const ready = !waitForLoaded || Boolean(state.loaded || state.cliMismatch);

    prevId = id;
    prevSession = session;
    prevPhase = phase;
    prevRunId = runId;

    if (phase === "connected" && ready && (!loadedForSession || enteredConnected || runChangedWhileConnected)) {
      loadedForSession = true;
      updateStore.load();
    }
  });
}

/** The short toast for the event on the connection named `name`, or null. */
export function serviceUpdateToast(event, data, name) {
  if (event === "update.available") return toastSettings("neutral", `Marasi ${data.version} available on ${name}`);
  if (event === "update.installed") return toastSettings("success", `Marasi ${data.version} installed on ${name}`);
  if (event === "update.failed") {
    if (data?.kind === "cancelled") return null;
    return toastSettings("error", `Marasi update failed on ${name}: ${data.message}`);
  }
  return null;
}
