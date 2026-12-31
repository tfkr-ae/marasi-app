// The connection store: the app's way to the Marasi service it works
// against. Its lifecycle is the pure `reduce(state, action)`, which returns
// the next state and the steps for the store to perform; the store performs
// them through the injected `api`, and each step's outcome comes back as the
// next action. Tests run the reducer alone, and the store with a fake api:
//
//   listConnections() -> {connections, activeId}     the saved connections (Go)
//   connectLocal(id) -> {url, password, startedByApp}  start or attach local
//                                                    connection id's instance (Go);
//                                                    startedByApp: the run is the
//                                                    app's (saved ownership)
//   startLocal(id, project)                          start local connection id's
//                                                    instance on project (Go)
//   stopLocal(id)                                    stop its instance (Go)
//   stopService(link) -> POST /service/stop           stop a remote service
//   connectionPassword(id) -> password               a remote's saved password (Go)
//   savePassword(id, password)                       replace it (Go)
//   setActive(id)                                    save the active connection (Go)
//   clearStores()                                    forget the last service's data
//   serviceStopped()                                 the stop took the proxy
//                                                    listener with it
//   confirmSwitch() -> bool                          the unsaved-work prompt (Go)
//   confirmRestart(openWS) -> bool                   the unsaved-work prompt before
//                                                    restarting the service (Go)
//   confirmLeave() -> bool                           the prompt when leaving a
//                                                    connection (Go)
//   saveStores()                                     optional: save what is still
//                                                    to be saved, before the app
//                                                    leaves the service or stops it
//   confirmFollow(project) -> bool                   the same prompt, for a project
//                                                    another client opened (Go)
//   loadDeclined()                                   the prompt kept the pages
//   use({url, password})                             point the service client
//   bind() -> link                                   the client bound to where it
//                                                    points now (client.js);
//                                                    reads and writes below take it
//   sessionBegan()                                   a new session began: cut the
//                                                    last one's in-flight work off
//   readStatus({timeout}, link) -> GET /service/status, giving up after `timeout` ms
//   probeStatus({timeout}, link) -> optional reconnect probe (flushes stale
//                                   pooled keep-alive sockets); falls back to
//                                   readStatus when omitted in tests
//   openEvents({onDrop, onReset, resume})             open GET /events; resume: from
//                                                    the last event id (no replay when false)
//   closeEvents()
//   resync()                                         re-read every store in place
//   loadProject(status, {current})                    load the service's project;
//                                                    current() is false once
//                                                    another attempt began
//   reloadProject(status, {current})                  the same, as after a switch
//                                                    (the pages remount)
//   markLoaded(path)                                  record `path` as loaded though
//                                                    its first load failed
//   cliMismatch(connection, status) -> mismatch|null  optional: the running service
//                                                    differs from the CLI the app
//                                                    carries; the first load waits
//   readControl(link) -> GET /service/control-listener/status
//   updateControl(body, link) -> POST /service/control-listener/update
//   restartService(link) -> POST /service/restart    restart the connected service
//   claimOwnedRun(id, runId)                         keep local ownership across a
//                                                    service-initiated restart (Go)
//   forgetPassword(id, origins)                       a remote's password is off (Go)
//   appOrigin() -> the app's own Origin
//   holdWrites(on)                                    refuse project writes while
//                                                    the service has another project
//
// Sharing and password changes (SHARE_LOCAL, STOP_SHARING, ROTATE_PASSWORD,
// SET_NO_PASSWORD) set `busy`, close /events, change the control listener,
// save a remote's new password (instance first, then the keychain), then
// `rejoin` quietly and resume the stream; a drop while busy is expected, not a reconnect.
//
// Phases: idle → starting (the local instance) → connecting (its status) →
// connected, reconnecting, auth-failed, project-changed, or failed with `error`
// (Retry begins again). Stop (asking first when the run isn't the app's)
// reaches `stopped`, which only Start (a local connection: a new session that
// starts the instance on its project and loads it in full) or Retry leaves. The
// mobile apps start remote only (APP_STARTED's remoteOnly): with no remote
// saved they wait in `unpaired`, without reaching for a local instance they
// can't run, until one is paired and switched to. To add an event: add its
// phase or action to `reduce`, its step to `perform`, and a scenario test.
// The password passes through steps and never lands in the state.
//
// Each attempt to reach a connection (start, switch, Retry, an edited
// address, a saved password) begins a new `session`. The store tags every
// step, stream handler and wait with the session that made it, and after
// each await a step whose session has ended does nothing: an older
// attempt's answer never points the client, touches /events or the stores,
// or dispatches. A new session also calls sessionBegan() before its steps,
// which detaches the service client and supersedes the project store's runs,
// so nothing the last session started reaches the next connection. Its
// service calls go through a link bound after its own use().
//
// A dropped stream reconnects and resumes from the last event id, so the
// service replays what was missed and nothing resyncs. The status's run ID
// tells a restart apart: a new one loads the project in full. A resume the
// service can't serve starts with a stream reset: "expired" or "invalid"
// resyncs every store in place, "restarted" loads in full.
//
// Another client (the Marasi CLI, another app) can switch the service's
// project while the app is connected: the project store's standing
// project.* listener hands the opened path to followSwitch. The status says
// whether the service still has it (a replayed switch may since be undone);
// if so, it goes the way of a reconnect that found another project. A new
// stream asks the same as it opens. Only a
// connected store follows, so a reconnect's own load is never doubled.
import { get, writable } from "svelte/store";
import { isIPv6 } from "../lib/launchpad/sending.js";
import { apiWarning } from "../lib/service/apiLevel.js";
import { isSuperseded } from "../lib/service/errors.js";
import { openWebSocketCount } from "../lib/service/status.js";

/** The state before the app starts reaching a service. */
export function initialConnection() {
  return {
    phase: "idle",
    // The attempt the store's effects belong to; begin() starts the next.
    session: 0,
    // The saved connections (Go's ListConnections), local first, and the
    // active one.
    connections: [localConnection],
    connection: localConnection,
    // The next connect remounts the pages: a switch, or Start after a stop.
    switching: false,
    // Where a refused password came from, to resume it once entered.
    authFrom: null,
    // The app started the local instance, so it stops it on quit (Go).
    owned: false,
    url: null,
    project: null,
    // The project a Start should reopen if it fails and is retried.
    startProject: null,
    // The instance the service runs as ("default" for the local one).
    instance: null,
    // The service's version, its API level, and the warning when the app
    // doesn't support that level (lib/service/apiLevel.js).
    version: null,
    api: null,
    apiWarning: null,
    // The service host's OS (runtime.GOOS), build channel ("release" |
    // "nightly", or null for dev/older services), and whether an installed
    // update awaits a restart (GET /service/status).
    os: null,
    channel: null,
    restartRequired: false,
    // The service process's run ID: a new one on a reconnect is a restart.
    runId: null,
    error: null,
    // This session's project has loaded (PROJECT_LOADED), and whether the
    // session failed loading it rather than reaching the service.
    loaded: false,
    loadFailed: false,
    // The running service's version differs from the CLI this app carries
    // (serviceCLIMismatch in lib/connection/carried.js): the first load waits
    // for Install, Update or Continue on the start screen.
    cliMismatch: null,
    // Reconnect attempts since the stream dropped, and whether one is
    // reaching the service now.
    attempt: 0,
    trying: false,
    // The project a reconnect found open instead, waiting for the
    // unsaved-work guard before it loads.
    pendingProject: null,
    // The control listener as the service reports it: {address,
    // passwordSet, allowedOrigins}, or null before it is read.
    control: null,
    // A change under way ("share", "rotate" or "password-off"); /events is
    // closed until it rejoins, and why the last one failed.
    busy: null,
    changeError: null,
    // The host the pairing code names instead of the listener's own.
    shareHost: "",
    // The app's own origin, which turning the password off always allows.
    appOrigin: null,
    // The service announced a restart (service.restarting) or the app
    // started one through POST /service/restart and hasn't answered as the
    // new run yet; why the last restart failed.
    restarting: false,
    restartError: null,
    // Restart waits for inline confirmation (remote or unowned local run),
    // is awaiting the unsaved-work guard, or was found unsupported (404/501).
    restartAsk: false,
    restartConfirming: false,
    restartSupported: true,
    // Incremented whenever POST /service/restart is refused with 409
    // checkpoint_items_held so the UI opens the Checkpoint held-items modal.
    restartHeld: 0,
    // Internal flags for an app-initiated restart: avoids a second
    // unsaved-work prompt on reconnect to the same project, and keeps a
    // previously owned local run owned across the successor's new run_id.
    appRestarting: false,
    claimOwnedRun: false,
    // Stop waits for the researcher's yes, since the run isn't the app's;
    // why the last Stop failed.
    stopAsk: false,
    stopError: null,
  };
}

const localConnection = { id: "local", kind: "local", name: "Local", url: "" };

/** Whether `err` is the service refusing the password (401 unauthorized). */
const isAuthRefusal = (err) => err?.code === "unauthorized" || err?.status === 401;

// Whether POST /service/restart was refused over held Checkpoint items.
const isRestartHeld = (err) => err?.code === "checkpoint_items_held";

// Whether POST /service/restart is unsupported by an older or non-restartable service.
const isRestartUnavailable = (err) =>
  err?.status === 404 || err?.status === 501 || err?.code === "restart_unavailable";

/** The wait before reconnect attempt `attempt` (1, 2, …): 1s doubling to 30s. */
function backoff(attempt) {
  return Math.min(2 ** (attempt - 1), 30) * 1000;
}

// What the store keeps of a service status.
const fromStatus = (status) => ({
  version: status.version ?? null,
  api: status.api ?? null,
  apiWarning: apiWarning(status.api),
  os: status.os || null,
  channel: status.channel || null,
  restartRequired: Boolean(status.restart_required),
  runId: status.run_id ?? null,
});

/** Whether `text` is an IPv4 or IPv6 address (no port, no brackets). */
export function isIP(text) {
  const value = String(text ?? "");
  if (/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(value)) {
    return value.split(".").every((part) => Number(part) <= 255);
  }
  return isIPv6(value);
}

/**
 * Whether `text` is an origin a browser sends: null, or SCHEME://HOST[:PORT]
 * with no path, query, credentials or wildcard (as Marasi checks it).
 */
function isOrigin(text) {
  return text === "null" || /^[a-z][a-z0-9+.-]*:\/\/(\[[0-9a-f:.]+\]|[^/?#@*\s:[\]]+)(:\d{1,5})?$/i.test(text);
}

// Valid host for a pairing code: either an IP or a hostname without scheme,
// port, path, query, fragment, brackets, percent-escapes or whitespace.
export function isShareHost(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return true;
  if (isIP(trimmed)) return true;
  if (/[:/?#@[\]%\s]/.test(trimmed)) return false;
  try {
    new URL(`http://${trimmed}`);
    return true;
  } catch {
    return false;
  }
}

// Without a password the service accepts only an IP (or localhost) as the
// Host, so a remote reached by hostname would lock the app out.
function reachableWithoutPassword(url) {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    return isIP(host) || host === "localhost";
  } catch {
    return false;
  }
}

const go = (state, patch, steps = []) => ({ state: { ...state, ...patch }, steps, refusal: null });
const refuse = (state, refusal) => ({ state, steps: [], refusal });

// Reaches the active connection from scratch: the local instance through
// the CLI, a remote with its saved password.
function begin(state) {
  const { connections, connection, switching, owned, appOrigin } = state;
  const fresh = {
    ...initialConnection(),
    session: state.session + 1,
    connections,
    connection,
    switching,
    owned,
    appOrigin,
  };
  if (connection.kind === "local") {
    return go(fresh, { phase: "starting" }, [{ type: "connect-local", id: connection.id }]);
  }
  return go(fresh, { phase: "connecting" }, [
    { type: "connect-remote", id: connection.id, url: connection.url },
  ]);
}

// The control listener status the service answers, in the store's shape.
function controlFrom(status) {
  return {
    address: status?.control_listener ?? null,
    passwordSet: Boolean(status?.password_set),
    allowedOrigins: status?.allowed_origins ?? [],
  };
}

const passwordOff = (state) => state.control !== null && !state.control.passwordSet;

// A change of the control listener (share, password): only on a connected
// service, one at a time. The stream closes until it rejoins.
function change(state, busy, body, patch = {}) {
  if (state.phase !== "connected") return refuse(state, "Connect first.");
  if (state.busy) return refuse(state, "Another change is under way.");
  return go(state, { ...patch, busy, changeError: null }, [
    { type: "close-events" },
    { type: "update-control", body },
  ]);
}

// An outcome for a connection the app has since switched away from.
const stale = (state, action) => action.id !== undefined && action.id !== state.connection.id;

// Whether the local instance is the app's after a start, attach or
// reconnect: Go's latest answer (it matches the instance's run ID against the
// one the app started), so an instance another client replaced stops being
// the app's. A remote's answer says nothing about the local instance.
function ownedAfter(state, action) {
  return state.connection.kind === "local" ? Boolean(action.startedByApp) : state.owned;
}

/** The next state for `action`, the steps to perform, and any refusal. */
export function reduce(state, action) {
  switch (action.type) {
    case "APP_STARTED": {
      if (state.phase !== "idle") return refuse(state, "The connection has already started.");
      if (!action.remoteOnly || state.connection.kind !== "local") return begin(state);
      // A phone runs no local instance: it reaches the first saved remote,
      // or waits for one to be paired.
      const remote = state.connections.find((c) => c.kind === "remote");
      if (!remote) return go(state, { phase: "unpaired" });
      const next = begin({ ...state, connection: remote });
      return { ...next, steps: [{ type: "set-active", id: remote.id }, ...next.steps] };
    }

    case "INSTANCE_UP":
      if (state.phase !== "starting") return refuse(state, "The app isn't starting the local instance.");
      return go(state, { phase: "connecting", owned: ownedAfter(state, action), url: action.url }, [
        { type: "use", url: action.url, password: action.password },
        { type: "read-status" },
      ]);

    case "INSTANCE_FAILED":
      if (state.phase !== "starting") return refuse(state, "The app isn't starting the local instance.");
      return go(state, { phase: "failed", error: action.error });

    case "CONNECTED": {
      if (state.phase !== "connecting") return refuse(state, "Nothing is connecting.");
      if (stale(state, action)) return refuse(state, "That connection isn't active any more.");
      const { status } = action;
      return go(
        state,
        {
          phase: "connected",
          url: action.url ?? state.url,
          switching: false,
          project: status.project,
          startProject: null,
          ...fromStatus(status),
          instance: status.instance ?? null,
          error: null,
        },
        // After a switch the pages remount on the other service's project.
        // The load opens /events once bootstrap hands back last_event_id
        // (or immediately before granular reads on a 404 fallback).
        [{ type: state.switching ? "reload-project" : "load-project", status, openEvents: true }],
      );
    }

    case "CONNECT_FAILED":
      if (state.phase !== "connecting") return refuse(state, "Nothing is connecting.");
      if (stale(state, action)) return refuse(state, "That connection isn't active any more.");
      return go(state, { phase: "failed", error: action.error });

    case "AUTH_REJECTED":
      // The service refused the password: ask for it, never retry on a timer.
      if (state.phase !== "connecting" && state.phase !== "reconnecting") return refuse(state, "Nothing is connecting.");
      if (stale(state, action)) return refuse(state, "That connection isn't active any more.");
      return go(
        state,
        {
          phase: "auth-failed",
          authFrom: state.phase,
          attempt: 0,
          trying: false,
          error: `${state.connection.name} refused the password`,
        },
        state.phase === "reconnecting" ? [{ type: "cancel-wait" }] : [],
      );

    case "ENTER_PASSWORD":
      if (state.phase !== "auth-failed") return refuse(state, "No password is being asked for.");
      if (!action.password) return refuse(state, "Enter the password.");
      return go(state, { error: null }, [{ type: "save-password", id: state.connection.id, password: action.password }]);

    case "PASSWORD_SAVED":
      if (state.phase !== "auth-failed") return refuse(state, "No password is being asked for.");
      if (stale(state, action)) return refuse(state, "That connection isn't active any more.");
      // A refused reconnect resumes in place; a refused connect begins again.
      if (state.authFrom === "reconnecting") {
        return go(state, { phase: "reconnecting", authFrom: null, trying: true, attempt: 1 }, [{ type: "reconnect" }]);
      }
      return begin(state);

    case "PASSWORD_SAVE_FAILED":
      if (state.phase !== "auth-failed") return refuse(state, "No password is being asked for.");
      return go(state, { error: action.error });

    case "CONNECTIONS_LOADED": {
      // The saved connections, on start and after one is added, edited or
      // removed. An edited address of the active remote reaches it again.
      // Before it starts, a window takes its start connection (startId, from
      // its start spec) when that is still saved, else the active one.
      const connections = action.connections?.length ? action.connections : [localConnection];
      const find = (id) => (id ? connections.find((c) => c.id === id) : undefined);
      const connection =
        (state.phase === "idle" ? (find(action.startId) ?? find(action.activeId)) : find(state.connection.id)) ??
        connections[0];
      const next = { ...state, connections, connection };
      const moved = state.phase !== "idle" && connection.kind === "remote" && connection.url !== state.connection.url;
      if (!moved) return go(next, {});
      const restart = begin(next);
      return { ...restart, steps: [{ type: "close-events" }, { type: "cancel-wait" }, ...restart.steps] };
    }

    case "SWITCH_CONNECTION": {
      if (action.id === state.connection.id) return refuse(state, "Already on that connection.");
      if (!state.connections.some((c) => c.id === action.id)) return refuse(state, "No such connection.");
      return go(state, {}, [{ type: "confirm-leave", id: action.id }]);
    }

    case "SWITCH_CONFIRMED": {
      const connection = state.connections.find((c) => c.id === action.id);
      if (!connection || connection.id === state.connection.id) return refuse(state, "No such connection.");
      // The local instance keeps running until quit, so `owned` stays.
      const next = begin({ ...state, connection, switching: true });
      return {
        ...next,
        steps: [
          { type: "close-events" },
          { type: "cancel-wait" },
          { type: "set-active", id: connection.id },
          { type: "clear-stores" },
          ...next.steps,
        ],
      };
    }

    case "APP_ORIGIN":
      return go(state, { appOrigin: action.origin || null });

    case "READ_CONTROL":
      if (state.phase !== "connected") return refuse(state, "Connect first.");
      return go(state, {}, [{ type: "read-control" }]);

    case "CONTROL_LOADED":
      return go(state, { control: controlFrom(action.control) });

    case "SHARE_LOCAL": {
      if (state.connection.kind !== "local") return refuse(state, "Only the local instance can be shared.");
      if (state.phase !== "connected") return refuse(state, "Connect first.");
      if (!isIP(action.address)) return refuse(state, "Pick an interface.");
      const port = Number(action.port);
      if (!Number.isInteger(port) || port < 0 || port > 65535) return refuse(state, "Enter a port from 0 to 65535.");
      const host = String(action.host ?? "").trim();
      if (host && !isShareHost(host)) return refuse(state, `${host} isn't a host.`);
      if (host && !isIP(host) && passwordOff(state)) return refuse(state, "Without a password, share by IP.");
      // Beyond loopback with no password, the service wants the consent.
      const body = { address: action.address, port, ...(passwordOff(state) ? { no_password: true } : {}) };
      return change(state, "share", body, { shareHost: host });
    }

    case "STOP_SHARING":
      if (state.connection.kind !== "local") return refuse(state, "Only the local instance can be shared.");
      return change(state, "share", { address: "127.0.0.1", port: 0 }, { shareHost: "" });

    case "SET_SHARE_HOST": {
      const host = String(action.host ?? "").trim();
      if (host && !isShareHost(host)) return refuse(state, `${host} isn't a host.`);
      if (host && !isIP(host) && passwordOff(state)) return refuse(state, "Without a password, share by IP.");
      return go(state, { shareHost: host });
    }

    case "ROTATE_PASSWORD":
      if (!action.password) return refuse(state, "Enter a password.");
      return change(state, "rotate", { password: action.password });

    case "SET_NO_PASSWORD": {
      const origins = (action.origins ?? []).map((o) => String(o).trim().toLowerCase()).filter(Boolean);
      if (!origins.length) return refuse(state, "Add at least one origin.");
      const bad = origins.find((o) => !isOrigin(o));
      if (bad) return refuse(state, `${bad} isn't an origin such as http://localhost:5173.`);
      // The service accepts only an IP host without a password, so a code
      // or an address naming a hostname could never connect.
      if (state.connection.kind === "local" && state.shareHost && !isIP(state.shareHost)) {
        return refuse(state, "Share by IP before turning the password off.");
      }
      if (state.connection.kind === "remote" && !reachableWithoutPassword(state.connection.url)) {
        return refuse(state, "Reach it by IP before turning the password off.");
      }
      const allowed = [...new Set([...origins, ...(state.appOrigin ? [state.appOrigin.toLowerCase()] : [])])];
      return change(state, "password-off", { no_password: true, allowed_origins: allowed });
    }

    case "CONTROL_UPDATED": {
      if (!state.busy) return refuse(state, "No change is under way.");
      const next = { ...state, control: controlFrom(action.control) };
      const remote = state.connection.kind === "remote";
      if (state.busy === "rotate" && remote) {
        return go(next, {}, [{ type: "store-password", id: state.connection.id, password: action.password }]);
      }
      if (state.busy === "password-off" && remote) {
        // The saved connection keeps the origins the service now allows.
        return go(next, {}, [{ type: "forget-password", id: state.connection.id, origins: next.control.allowedOrigins }]);
      }
      // The local instance's address and password are read back from it.
      return go(next, {}, [{ type: "rejoin" }]);
    }

    case "CONTROL_FAILED":
      if (!state.busy) return refuse(state, "No change is under way.");
      return go(state, { busy: null, changeError: action.error }, [{ type: "open-events", resume: true }]);

    case "KEYCHAIN_DONE":
      if (!state.busy) return refuse(state, "No change is under way.");
      return go(state, { changeError: action.error ? `Saving the password failed: ${action.error}` : null }, [
        { type: "rejoin", password: action.password ?? "" },
      ]);

    case "REJOINED":
      if (!state.busy) return refuse(state, "No change is under way.");
      return go(
        state,
        {
          busy: null,
          url: action.url ?? state.url,
          control: action.control ? controlFrom(action.control) : state.control,
          owned: ownedAfter(state, action),
        },
        // The stream closed for the change: resume it from the last event.
        [{ type: "open-events", resume: true }],
      );

    case "REJOIN_FAILED":
      // The change landed but the app couldn't reach the service after it:
      // reconnect as after any drop, or ask for a refused password.
      if (!state.busy) return refuse(state, "No change is under way.");
      if (action.auth) {
        return go(state, {
          busy: null,
          phase: "auth-failed",
          authFrom: "reconnecting",
          error: `${state.connection.name} refused the password`,
        });
      }
      return go(state, { busy: null, phase: "reconnecting", attempt: 1, trying: false, changeError: action.error ?? null }, [
        { type: "wait", ms: backoff(1) },
      ]);

    case "STREAM_DROPPED": {
      // A change closed the stream on purpose and rejoins by itself.
      if (state.busy) return go(state, {});
      // A drop of the stream (whatever the reason: a network failure, a
      // restart, the service dropping a subscriber whose queue overflowed
      // after `stream.dropped`), or a failed reconnect attempt. The pages
      // stay; only the stream goes.
      if (state.phase !== "connected" && state.phase !== "reconnecting") return refuse(state, "Not connected.");
      const attempt = state.attempt + 1;
      return go(state, { phase: "reconnecting", attempt, trying: false, restartAsk: false, restartConfirming: false }, [
        ...(state.phase === "connected" ? [{ type: "close-events" }] : []),
        { type: "wait", ms: backoff(attempt) },
      ]);
    }

    case "RECONNECT_NOW":
      // The wait ended, or Retry now.
      if (state.phase !== "reconnecting") return refuse(state, "Not reconnecting.");
      if (state.trying) return refuse(state, "Already reconnecting.");
      return go(state, { trying: true }, [{ type: "cancel-wait" }, { type: "reconnect" }]);

    case "RECONNECTED": {
      if (state.phase !== "reconnecting") return refuse(state, "Not reconnecting.");
      const { status } = action;
      // The run ID changes on every start of the service process, so a new
      // one is a restart: its replay buffer and every id the app holds are
      // gone. The same run resumes the stream, and the service replays what
      // was missed. A service without a run ID can't resume: resync.
      const restarted = (status.run_id ?? null) !== state.runId;
      const patch = {
        attempt: 0,
        trying: false,
        // An Update from the start screen's version check restarted it.
        cliMismatch: null,
        restarting: false,
        appRestarting: false,
        claimOwnedRun: false,
        url: action.url ?? state.url,
        owned: ownedAfter(state, action),
        ...fromStatus(status),
      };
      if (status.project === state.project && !status.run_id && !state.runId) {
        return go(state, { ...patch, phase: "connected" }, [{ type: "open-events", resume: false }, { type: "resync" }]);
      }
      if (status.project === state.project && !restarted) {
        return go(state, { ...patch, phase: "connected" }, [{ type: "open-events", resume: true }]);
      }
      if (status.project === state.project && restarted && state.appRestarting) {
        // An app-initiated restart already passed the unsaved-work guard
        // before sending POST /service/restart; reload without asking twice.
        // Before the first load (the start screen's Update), it is the first
        // load, with its version check and Continue on failure.
        return go(state, { ...patch, phase: "connected" }, [
          { type: state.loaded ? "reload-project" : "load-project", status, openEvents: true },
        ]);
      }
      return go(state, { ...patch, phase: "project-changed", pendingProject: status.project }, [
        { type: "confirm-load", status },
      ]);
    }

    case "STREAM_RESET":
      // The first event of a resume the service couldn't serve.
      if (state.phase !== "connected" || state.busy) return refuse(state, "Not connected.");
      if (action.reason === "restarted") {
        // Another run answered: load in full, then read its run ID.
        return go(state, { phase: "project-changed", pendingProject: state.project, runId: null }, [
          { type: "close-events" },
          { type: "confirm-load", status: { project: state.project } },
        ]);
      }
      // "expired" (older than the replay buffer), "invalid", or "none" (the
      // client had no id to resume from): nothing was replayed, so read
      // every store again.
      return go(state, {}, [{ type: "resync" }]);

    case "SERVICE_RESTARTING":
      // `marasi service restart` (or another client) restarts the service:
      // the stream drops next, and the new run ID loads in full.
      return go(state, { restarting: true, restartError: null });

    case "SERVICE_RESTART_FAILED":
      // The service kept or rolled back to its old run.
      return go(state, {
        restarting: false,
        appRestarting: false,
        claimOwnedRun: false,
        restartError: action.failure?.error || "Restart failed",
      });

    case "RESTART": {
      if (state.phase !== "connected") return refuse(state, "Connect first.");
      if (state.busy || state.restarting || state.restartConfirming) return refuse(state, "Another change is under way.");
      if (!state.restartSupported) return refuse(state, "This service doesn't support restart.");
      const remote = state.connection.kind === "remote";
      if ((remote || !state.owned) && !action.confirmed) {
        return go(state, { restartAsk: true, stopAsk: false, restartError: null });
      }
      return go(state, { restartAsk: false, stopAsk: false, restartConfirming: true, restartError: null }, [
        { type: "confirm-restart" },
      ]);
    }

    case "CANCEL_RESTART":
      return go(state, { restartAsk: false });

    case "RESTART_CANCELLED":
      return go(state, { restartConfirming: false });

    case "RESTART_CONFIRMED": {
      if (state.phase !== "connected" || state.busy || state.restarting) {
        return go(state, { restartConfirming: false });
      }
      const claimOwnedRun = state.connection.kind === "local" && state.owned;
      return go(
        state,
        {
          restartAsk: false,
          restartConfirming: false,
          restarting: true,
          restartError: null,
          appRestarting: true,
          claimOwnedRun,
        },
        [{ type: "restart-service" }],
      );
    }

    case "RESTART_ACCEPTED": {
      // Handover finished and the successor is ready; reconnect immediately.
      if (!state.restarting) return go(state, {});
      if (state.phase === "connected") {
        return go(state, { phase: "reconnecting", attempt: 1, trying: true }, [
          { type: "close-events" },
          { type: "reconnect" },
        ]);
      }
      if (state.phase === "reconnecting" && !state.trying) {
        return go(state, { trying: true }, [{ type: "cancel-wait" }, { type: "reconnect" }]);
      }
      return go(state, {});
    }

    case "RESTART_HELD":
      return go(state, {
        restarting: false,
        restartError: null,
        restartHeld: state.restartHeld + 1,
        appRestarting: false,
        claimOwnedRun: false,
      });

    case "RESTART_UNAVAILABLE":
      return go(state, {
        restarting: false,
        restartError: null,
        restartSupported: false,
        appRestarting: false,
        claimOwnedRun: false,
      });

    case "RESTART_FAILED":
      return go(state, {
        restarting: false,
        appRestarting: false,
        claimOwnedRun: false,
        restartError: state.restartError || action.error,
      });

    case "FOLLOW_SWITCH":
      // Another client opened `path` on the service: read which project it
      // has open now before acting on it.
      if (state.phase !== "connected" || state.busy) return refuse(state, "Not connected.");
      if (action.path === state.project) return go(state, {});
      return go(state, {}, [{ type: "check-switch" }]);

    case "SWITCH_CHECKED": {
      if (state.phase !== "connected" || state.busy) return refuse(state, "Not connected.");
      const project = action.status?.project;
      if (!project || project === state.project) return go(state, {});
      // The service already switched: the old pages can't take its events,
      // so the stream closes until the full load, or Load it.
      return go(state, { phase: "project-changed", pendingProject: project }, [
        { type: "close-events" },
        { type: "confirm-load", status: { project }, follow: true },
      ]);
    }

    case "STATUS_REFRESHED":
      if (state.phase !== "connected") return refuse(state, "Not connected.");
      return go(state, fromStatus(action.status));

    case "LOAD_PROJECT":
      // Load the project a reconnect found, after declining it once.
      if (state.phase !== "project-changed") return refuse(state, "No project waits to load.");
      return go(state, {}, [{ type: "confirm-load", status: { project: state.pendingProject } }]);

    case "LOAD_CONFIRMED": {
      if (state.phase !== "project-changed") return refuse(state, "No project waits to load.");
      const status = { project: state.pendingProject };
      return go(state, { phase: "connected", project: state.pendingProject, pendingProject: null }, [
        { type: "reload-project", status, openEvents: true },
        // A stream reset said it restarted without naming the new run.
        ...(state.runId === null ? [{ type: "refresh-status" }] : []),
      ]);
    }

    case "LOAD_DECLINED":
      if (state.phase !== "project-changed") return refuse(state, "No project waits to load.");
      return go(state, {});

    case "PROJECT_LOADED":
      // A switch loaded another project: reconnects compare against it.
      // After a failed first load, opening another project recovers the
      // connection and reopens the event stream.
      if (state.phase === "failed" && state.loadFailed) {
        return go(
          state,
          { phase: "connected", project: action.path, loaded: true, loadFailed: false, error: null },
          [{ type: "open-events", resume: false }],
        );
      }
      return go(state, { project: action.path, loaded: true });

    case "LOAD_FAILED":
      // Loading the project on connecting failed: the start screen says
      // why and offers Retry, which reaches the service again.
      if (state.phase !== "connected" || state.loaded) return refuse(state, "No project is loading.");
      return go(state, { phase: "failed", error: action.error, loadFailed: true }, [{ type: "close-events" }]);

    case "CONTINUE_PROJECT":
      // After a failed first load, enter the project anyway: the stores
      // that loaded keep their data, the stream reopens and every store
      // reads again in place.
      if (state.phase !== "failed" || !state.loadFailed || !state.project) {
        return refuse(state, "No project failed to load.");
      }
      return go(state, { phase: "connected", loaded: true, loadFailed: false, error: null }, [
        { type: "open-events", resume: false },
        { type: "mark-loaded", path: state.project },
        { type: "resync" },
      ]);

    case "CLI_MISMATCH":
      // The running service isn't the CLI this app carries: the first load
      // waits while the start screen offers Install, Update or Continue.
      if (state.phase !== "connected" || state.loaded) return refuse(state, "No project is loading.");
      // The stream closes meanwhile, so an Install's restart isn't a drop.
      return go(state, { cliMismatch: action.mismatch }, [{ type: "close-events" }]);

    case "KEEP_SERVICE_VERSION":
      // Continue with the running version: load its project as it is.
      if (state.phase !== "connected" || state.loaded || !state.cliMismatch) {
        return refuse(state, "No version mismatch waits.");
      }
      return go(state, { cliMismatch: null }, [
        { type: "load-project", status: { project: state.project }, skipCLICheck: true, openEvents: true },
      ]);

    case "RETRY": {
      // A first load that hasn't finished can start over too: one read
      // may never answer.
      if (state.phase === "connected" && !state.loaded) return begin(state);
      if (!["failed", "auth-failed", "stopped"].includes(state.phase)) return refuse(state, "Nothing to retry.");
      if (state.connection.kind === "local" && state.startProject) {
        const project = state.startProject;
        const next = begin({ ...state, switching: true });
        return {
          ...next,
          state: { ...next.state, startProject: project },
          steps: [{ type: "start-local", id: state.connection.id, project }],
        };
      }
      return begin(state);
    }

    case "STOP": {
      // Stop the active connection's instance. A run the app doesn't own
      // asks first (as Restart does), and so does every remote, which the
      // app can't start again; a remote stops through the service's own
      // stop route. The stream closes, so its drop is expected while `busy`.
      if (state.phase !== "connected") return refuse(state, "Connect first.");
      if (state.busy || state.restarting || state.restartConfirming) return refuse(state, "Another change is under way.");
      const remote = state.connection.kind === "remote";
      if ((remote || !state.owned) && !action.confirmed) return go(state, { stopAsk: true, restartAsk: false, stopError: null });
      return go(state, { busy: "stop", stopAsk: false, restartAsk: false, stopError: null }, [
        { type: "close-events" },
        remote ? { type: "stop-service" } : { type: "stop-instance", id: state.connection.id },
      ]);
    }

    case "CANCEL_STOP":
      return go(state, { stopAsk: false });

    case "INSTANCE_STOPPED":
      // `stopped` names no connection kind: a remote's stop reaches it too.
      // The pages stay, dimmed and inert, on the project Start opens again.
      // The proxy listener stopped with it, though no listener.stopped event
      // came over the closed stream (`service-stopped`).
      if (state.busy !== "stop") return refuse(state, "No stop is under way.");
      return go(
        state,
        { phase: "stopped", busy: null, owned: false, attempt: 0, trying: false, restarting: false, restartRequired: false },
        [{ type: "service-stopped" }],
      );

    case "STOP_FAILED":
      if (state.busy !== "stop") return refuse(state, "No stop is under way.");
      return go(state, { busy: null, stopError: action.error }, [{ type: "open-events", resume: true }]);

    case "START": {
      // A new session that starts the stopped instance on the project the
      // pages showed, then connects and loads it in full.
      if (state.phase !== "stopped") return refuse(state, "Marasi isn't stopped.");
      if (state.connection.kind !== "local") return refuse(state, "The app can't start a remote.");
      const { project } = state;
      const next = begin({ ...state, switching: true });
      return {
        ...next,
        state: { ...next.state, startProject: project },
        steps: [{ type: "start-local", id: state.connection.id, project }],
      };
    }

    default:
      return refuse(state, `Unknown action ${action.type}`);
  }
}

const message = (err) => String(err?.message ?? err);

// How long a status read waits for the service: a host that drops packets
// (a blackhole, a sleeping VPN peer) fails the connect instead of keeping
// it Connecting.
const STATUS_TIMEOUT_MS = 10_000;
const statusWait = { timeout: STATUS_TIMEOUT_MS };

export function createConnectionStore(api, timers = globalThis) {
  const store = writable(initialConnection());
  // The pending wait before the next reconnect attempt.
  let waiting = null;
  // Session id for which /events is currently open, or null.
  let eventsOpenSession = null;

  function openEventsForSession(session, { resume = false, lastEventId = "" } = {}) {
    eventsOpenSession = session;
    const seeded = !resume && Boolean(lastEventId);
    api.openEvents({
      resume: Boolean(resume),
      ...(lastEventId ? { lastEventId } : {}),
      // A new stream doesn't tell of a switch made before it opened, such
      // as while the unsaved-work prompt showed. When opened from bootstrap's
      // last_event_id, the service replays any switch since the snapshot.
      onOpen: () => resume || seeded || settle(session, { type: "FOLLOW_SWITCH", path: null }),
      onDrop: () => {
        if (eventsOpenSession === session) eventsOpenSession = null;
        settle(session, { type: "STREAM_DROPPED" });
      },
      onReset: (reason) => settle(session, { type: "STREAM_RESET", reason }),
    });
  }

  function makeOpenEventsCallback(session, shouldOpen) {
    let opened = false;
    const open = ({ lastEventId = "" } = {}) => {
      if (!shouldOpen || opened || eventsOpenSession === session || !current(session)) return;
      opened = true;
      openEventsForSession(session, { resume: false, lastEventId });
    };
    return { open, wasOpened: () => opened };
  }

  function dispatch(action) {
    const previous = get(store);
    const next = reduce(previous, action);
    if (next.refusal) return next.refusal;
    store.set(next.state);
    // While the service has another project open than the pages show,
    // their writes would land in it: hold them until the full load.
    const held = next.state.phase === "project-changed";
    if (held !== (previous.phase === "project-changed")) api.holdWrites?.(held);
    if (next.state.session !== previous.session) {
      eventsOpenSession = null;
      api.sessionBegan?.();
    }
    if (
      action.type === "PROJECT_LOADED" &&
      next.state.phase === "connected" &&
      eventsOpenSession !== next.state.session &&
      !next.steps.some((step) => step.type === "open-events")
    ) {
      // A project switch superseded a hanging first load before /events opened.
      openEventsForSession(next.state.session, { resume: false });
    }
    for (const step of next.steps) perform(step, next.state.session);
    return null;
  }

  // Whether `session` is still the store's attempt: a step checks it after
  // every await, before anything it does next.
  const current = (session) => get(store).session === session;
  // Dispatches an outcome of `session`, unless a newer attempt has begun.
  const settle = (session, action) => {
    if (current(session)) dispatch(action);
  };

  async function logged(what, run) {
    try {
      return await run();
    } catch (err) {
      console.error(what, err);
    }
  }

  const saveStores = () => logged("Saving the stores before leaving failed:", async () => api.saveStores?.());

  async function perform(step, session) {
    switch (step.type) {
      case "start-local":
      case "connect-local": {
        let local;
        try {
          if (step.type === "start-local") {
            await api.startLocal(step.id, step.project ?? "");
            if (!current(session)) return;
          }
          local = await api.connectLocal(step.id);
        } catch (err) {
          settle(session, { type: "INSTANCE_FAILED", error: message(err) });
          return;
        }
        settle(session, { type: "INSTANCE_UP", url: local.url, password: local.password, startedByApp: local.startedByApp });
        return;
      }
      case "connect-remote": {
        let status;
        try {
          const password = await api.connectionPassword(step.id);
          if (!current(session)) return;
          api.use({ url: step.url, password });
          status = await api.readStatus(statusWait, api.bind?.());
        } catch (err) {
          settle(
            session,
            isAuthRefusal(err)
              ? { type: "AUTH_REJECTED", id: step.id }
              : { type: "CONNECT_FAILED", id: step.id, error: message(err) },
          );
          return;
        }
        settle(session, { type: "CONNECTED", id: step.id, url: step.url, status });
        return;
      }
      case "save-password":
        try {
          await api.savePassword(step.id, step.password);
        } catch (err) {
          settle(session, { type: "PASSWORD_SAVE_FAILED", error: message(err) });
          return;
        }
        settle(session, { type: "PASSWORD_SAVED", id: step.id });
        return;
      case "confirm-leave": {
        // The user's choice, not an attempt's outcome: a yes switches
        // whichever attempt is current (SWITCH_CONFIRMED checks the id).
        const agreed = await logged("Asking about unsaved work failed:", () => (api.confirmLeave ?? api.confirmSwitch)());
        if (!agreed) return;
        await saveStores();
        dispatch({ type: "SWITCH_CONFIRMED", id: step.id });
        return;
      }
      case "set-active":
        await logged("Saving the active connection failed:", () => api.setActive(step.id));
        return;
      case "service-stopped":
        await logged("Showing the stopped listener failed:", () => api.serviceStopped());
        return;
      case "clear-stores":
        await logged("Clearing the stores failed:", () => api.clearStores());
        return;
      case "use":
        api.use({ url: step.url, password: step.password });
        return;
      case "read-status": {
        let status;
        try {
          status = await api.readStatus(statusWait, api.bind?.());
        } catch (err) {
          settle(session, isAuthRefusal(err) ? { type: "AUTH_REJECTED" } : { type: "CONNECT_FAILED", error: message(err) });
          return;
        }
        settle(session, { type: "CONNECTED", status });
        return;
      }
      case "open-events":
        openEventsForSession(session, { resume: Boolean(step.resume) });
        return;
      case "refresh-status":
      case "check-switch": {
        const status = await logged("Reading the service status failed:", () => api.readStatus(statusWait, api.bind?.()));
        if (status) {
          settle(session, { type: step.type === "check-switch" ? "SWITCH_CHECKED" : "STATUS_REFRESHED", status });
        }
        return;
      }
      case "wait":
        timers.clearTimeout(waiting);
        waiting = timers.setTimeout(() => {
          waiting = null;
          settle(session, { type: "RECONNECT_NOW" });
        }, step.ms);
        return;
      case "cancel-wait":
        if (waiting !== null) timers.clearTimeout(waiting);
        waiting = null;
        return;
      case "reconnect": {
        // The local instance's address can change (its control listener
        // restarted on a new port), so reach it as on starting. A remote is
        // reached with its saved password, which may have changed.
        const { connection, runId: previousRunId, claimOwnedRun } = get(store);
        let reached, status;
        try {
          if (connection.kind === "local") {
            reached = await api.connectLocal(connection.id);
          } else {
            reached = { url: connection.url, password: await api.connectionPassword(connection.id), startedByApp: false };
          }
          if (!current(session)) return;
          api.use({ url: reached.url, password: reached.password });
          status = await (api.probeStatus ?? api.readStatus)(statusWait, api.bind?.());
          if (!current(session)) return;
          if (claimOwnedRun && status.run_id && status.run_id !== previousRunId) {
            await api.claimOwnedRun(connection.id, status.run_id);
            if (!current(session)) return;
            reached = { ...reached, startedByApp: true };
          }
        } catch (err) {
          if (!current(session)) return;
          if (isAuthRefusal(err)) {
            dispatch({ type: "AUTH_REJECTED", id: connection.id });
            return;
          }
          console.error("Reconnecting to Marasi failed:", err);
          dispatch({ type: "STREAM_DROPPED" });
          return;
        }
        settle(session, { type: "RECONNECTED", url: reached.url, startedByApp: reached.startedByApp, status });
        return;
      }
      case "resync":
        await logged("Resyncing the stores failed:", () => api.resync());
        return;
      case "confirm-load": {
        const agreed = await logged("Asking about unsaved work failed:", () =>
          step.follow ? api.confirmFollow(step.status.project) : api.confirmSwitch(),
        );
        if (!current(session)) return;
        dispatch({ type: agreed ? "LOAD_CONFIRMED" : "LOAD_DECLINED" });
        if (!agreed) api.loadDeclined?.();
        return;
      }
      case "reload-project": {
        const events = makeOpenEventsCallback(session, Boolean(step.openEvents));
        await logged("Loading the service's project failed:", () =>
          api.reloadProject(step.status, {
            current: () => current(session),
            openEvents: events.open,
          }),
        );
        if (!events.wasOpened()) events.open();
        return;
      }
      case "close-events":
        eventsOpenSession = null;
        api.closeEvents();
        return;
      case "read-control": {
        const control = await logged("Reading the control listener failed:", () => api.readControl(api.bind?.()));
        if (control) settle(session, { type: "CONTROL_LOADED", control });
        return;
      }
      case "update-control": {
        let control;
        try {
          control = await api.updateControl(step.body, api.bind?.());
        } catch (err) {
          settle(session, { type: "CONTROL_FAILED", error: message(err) });
          return;
        }
        settle(session, { type: "CONTROL_UPDATED", control, password: step.body.password });
        return;
      }
      case "store-password":
      case "forget-password": {
        const password = step.type === "store-password" ? step.password : "";
        try {
          await (step.type === "store-password"
            ? api.savePassword(step.id, step.password)
            : api.forgetPassword(step.id, step.origins));
        } catch (err) {
          settle(session, { type: "KEYCHAIN_DONE", password, error: message(err) });
          return;
        }
        settle(session, { type: "KEYCHAIN_DONE", password });
        return;
      }
      case "rejoin": {
        // After a change the app reaches the service again on purpose: the
        // local instance through Go (its address or password moved), a
        // remote with the password the change set.
        const { connection } = get(store);
        let reached, control;
        try {
          reached =
            connection.kind === "local"
              ? await api.connectLocal(connection.id)
              : { url: connection.url, password: step.password ?? "", startedByApp: false };
          if (!current(session)) return;
          api.use({ url: reached.url, password: reached.password });
          const link = api.bind?.();
          await api.readStatus(statusWait, link);
          control = await api.readControl(link).catch(() => null);
        } catch (err) {
          settle(session, { type: "REJOIN_FAILED", auth: isAuthRefusal(err), error: message(err) });
          return;
        }
        settle(session, { type: "REJOINED", url: reached.url, startedByApp: reached.startedByApp, control });
        return;
      }
      case "confirm-restart": {
        let openWebSockets = 0;
        if (api.readStatus) {
          try {
            const status = await api.readStatus(statusWait, api.bind?.());
            openWebSockets = openWebSocketCount(status);
          } catch (err) {
            if (!current(session) || isSuperseded(err)) return;
            console.error("Reading open WebSockets before restart failed:", err);
          }
        }
        if (!current(session)) return;
        const agreed = await logged("Asking about unsaved work failed:", () =>
          (api.confirmRestart ?? api.confirmSwitch)(openWebSockets),
        );
        settle(session, { type: agreed ? "RESTART_CONFIRMED" : "RESTART_CANCELLED" });
        return;
      }
      case "restart-service": {
        await saveStores();
        if (!current(session)) return;
        try {
          await api.restartService(api.bind?.());
        } catch (err) {
          if (err?.code === "superseded") return;
          if (isRestartHeld(err)) {
            settle(session, { type: "RESTART_HELD" });
            return;
          }
          if (isRestartUnavailable(err)) {
            settle(session, { type: "RESTART_UNAVAILABLE" });
            return;
          }
          if (err?.code === "unreachable") {
            // The old process may have exited before flushing the 200 response;
            // let reconnect probe the successor (or recover if it never exited).
            settle(session, { type: "RESTART_ACCEPTED" });
            return;
          }
          settle(session, { type: "RESTART_FAILED", error: err?.body?.message || message(err) });
          return;
        }
        settle(session, { type: "RESTART_ACCEPTED" });
        return;
      }
      case "stop-instance":
      case "stop-service":
        // A remote stops via POST /service/stop; a refusal shows as the
        // service's other refusals do, and the connection stays.
        await saveStores();
        if (!current(session)) return;
        try {
          await (step.type === "stop-service" ? api.stopService(api.bind()) : api.stopLocal(step.id));
        } catch (err) {
          settle(session, { type: "STOP_FAILED", error: message(err) });
          return;
        }
        settle(session, { type: "INSTANCE_STOPPED" });
        return;
      case "mark-loaded":
        api.markLoaded?.(step.path);
        return;
      case "load-project": {
        if (!step.skipCLICheck && api.cliMismatch) {
          let mismatch = null;
          try {
            mismatch = await api.cliMismatch(get(store).connection, step.status);
          } catch (err) {
            console.error("Comparing the service with the carried CLI failed:", err);
          }
          if (!current(session)) return;
          if (mismatch) {
            settle(session, { type: "CLI_MISMATCH", mismatch });
            return;
          }
        }
        const events = makeOpenEventsCallback(session, Boolean(step.openEvents));
        try {
          await api.loadProject(step.status, {
            current: () => current(session),
            openEvents: events.open,
          });
        } catch (err) {
          console.error("Loading the service's project failed:", err);
          settle(session, { type: "LOAD_FAILED", error: message(err) });
          return;
        }
        if (!events.wasOpened()) events.open();
        return;
      }
    }
  }

  /** Reads the saved connections (on start, and after a change). */
  async function load(startId) {
    const saved = await api.listConnections();
    dispatch({ type: "CONNECTIONS_LOADED", connections: saved.connections, activeId: saved.activeId, startId });
  }

  return {
    subscribe: store.subscribe,
    load,
    /** Switches to connection `id`, asking about unsaved work first. */
    switchTo: (id) => dispatch({ type: "SWITCH_CONNECTION", id }),
    /** Saves the password a refusal asked for, then connects again. */
    enterPassword: (password) => dispatch({ type: "ENTER_PASSWORD", password }),
    /**
     * Reads the saved connections, then starts reaching the window's start
     * connection (`startId`, from its start spec) or else the active one,
     * once, when the window opens. Without them it reaches the local one,
     * or with `remoteOnly` (the mobile apps) the first remote, else waits
     * `unpaired`.
     */
    async start({ remoteOnly = false, startId = null } = {}) {
      if (api.appOrigin) dispatch({ type: "APP_ORIGIN", origin: api.appOrigin() });
      if (api.listConnections) {
        await load(startId).catch((err) => console.error("Reading the saved connections failed:", err));
      }
      return dispatch({ type: "APP_STARTED", remoteOnly });
    },
    /** Enters the project after its first load failed, with what did load. */
    continueProject: () => dispatch({ type: "CONTINUE_PROJECT" }),
    /** Loads the project on the running service despite a CLI version mismatch. */
    keepServiceVersion: () => dispatch({ type: "KEEP_SERVICE_VERSION" }),
    /** Begins again after a failure, or reaches a stopped remote again. */
    retry: () => dispatch({ type: "RETRY" }),
    /** Stops the active connection's instance, asking first for a remote or a run that isn't the app's. */
    stop: () => dispatch({ type: "STOP" }),
    /** Stops it after the researcher said yes. */
    confirmStop: () => dispatch({ type: "STOP", confirmed: true }),
    cancelStop: () => dispatch({ type: "CANCEL_STOP" }),
    /** Restarts the active connection's service through POST /service/restart, asking first for a remote or unowned local run. */
    restart: () => dispatch({ type: "RESTART" }),
    /** Restarts it after the researcher confirmed inline. */
    confirmRestart: () => dispatch({ type: "RESTART", confirmed: true }),
    cancelRestart: () => dispatch({ type: "CANCEL_RESTART" }),
    /** Starts the stopped local instance on its project and loads it in full. */
    startInstance: () => dispatch({ type: "START" }),
    /** Reconnects now instead of waiting (the banner's Retry now). */
    retryNow: () => dispatch({ type: "RECONNECT_NOW" }),
    /**
     * Follows the service to `path`, which another client opened (the
     * project store's standing listener): loads it in full after the
     * unsaved-work prompt, or holds the pages as a declined reconnect does.
     */
    followSwitch: (path) => dispatch({ type: "FOLLOW_SWITCH", path }),
    /** Loads the project a reconnect found, asking about unsaved work again. */
    loadPending: () => dispatch({ type: "LOAD_PROJECT" }),
    /** Reads the control listener (sharing, password, origins). */
    readControl: () => dispatch({ type: "READ_CONTROL" }),
    /** Shares the local instance on `address:port`; `host` names it in the code. */
    share: (address, port, host = "") => dispatch({ type: "SHARE_LOCAL", address, port, host }),
    /** Rebinds the local instance's control listener to loopback. */
    stopSharing: () => dispatch({ type: "STOP_SHARING" }),
    /** The host the pairing code names instead of the listener's own. */
    setShareHost: (host) => dispatch({ type: "SET_SHARE_HOST", host }),
    /** Sets a new password (generated when none is given) and stays connected. */
    changePassword: (password = newPassword()) => dispatch({ type: "ROTATE_PASSWORD", password }),
    /** Removes the password, allowing `origins` plus the app's own. */
    turnOffPassword: (origins) => dispatch({ type: "SET_NO_PASSWORD", origins }),
    dispatch,
  };
}

/** A random control password, URL-safe base64 as the Go side makes them. */
export function newPassword() {
  const bytes = new Uint8Array(24);
  globalThis.crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
