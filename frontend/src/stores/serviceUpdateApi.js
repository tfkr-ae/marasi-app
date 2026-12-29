// The service update API adapter over the service client: the control API
// routes for inspecting, checking, installing, cancelling, changing channel,
// and reinstalling a connected service's own update (service/update_routes.go).
// Maps snake_case API payloads and live SSE events to the camelCase shapes
// `serviceUpdate.js` reads, so only this adapter knows the wire field names.
// Each call accepts a bound link from `bind()` so connection switches supersede
// in-flight calls cleanly.

/** Normalizes an available-update payload (`GET /update`, `update.available`). */
function toAvailable(raw) {
  if (!raw || !raw.version) return null;
  return {
    version: raw.version,
    channel: raw.channel ?? "",
    notes: raw.notes ?? "",
    page: raw.page ?? "",
  };
}

function toInstallState(raw) {
  if (!raw || typeof raw !== "object") return null;
  const err = raw.error && typeof raw.error === "object"
    ? {
        kind: raw.error.kind ?? "",
        step: raw.error.step ?? "",
        message: raw.error.message ?? "",
        page: raw.error.page ?? "",
      }
    : null;
  return {
    state: raw.state ?? "idle",
    version: raw.version ?? "",
    step: raw.step ?? "",
    received: raw.received ?? 0,
    total: raw.total ?? 0,
    error: err,
  };
}

/** Normalizes a snapshot from `GET /update`, `POST /update/check`, or `PUT /update/channel`. */
function toUpdateSnapshot(raw) {
  if (!raw || typeof raw !== "object") return null;
  const installed = raw.installed
    ? { version: raw.installed.version ?? "", channel: raw.installed.channel ?? null }
    : null;
  return {
    installed,
    development: Boolean(raw.development),
    channel: raw.channel ?? installed?.channel ?? null,
    checkError: raw.last_check?.error ?? "",
    available: toAvailable(raw.available),
    install: toInstallState(raw.install),
    restartRequired: Boolean(raw.restart_required),
    installPath: raw.install_path ?? "",
  };
}

/** Normalizes the 202 response from `POST /update/install` or `POST /update/reinstall`. */
function toInstallStart(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    joined: Boolean(raw.joined),
    install: toInstallState(raw.install),
    installPath: raw.install_path ?? "",
  };
}

/** Normalizes a live `update.*` SSE event payload at the event boundary. */
export function toUpdateEvent(name, raw) {
  const e = raw && typeof raw === "object" ? raw : {};
  if (name === "update.available") return toAvailable(e);
  if (name === "update.installed") {
    return {
      version: e.version,
      installPath: e.install_path,
    };
  }
  return e;
}

/** Attaches camelCase error body details onto a rejected ServiceError. */
function normalizeUpdateError(err) {
  if (err && typeof err === "object" && err.body && typeof err.body === "object") {
    err.details = {
      page: err.body.page ?? "",
      installPath: err.body.install_path ?? "",
      instance: err.body.instance ?? "",
    };
  }
  throw err;
}

/** `beforeInstall` runs before an install, which restarts the service. */
export function createServiceUpdateApi(client, { beforeInstall = async () => {} } = {}) {
  return {
    bind: () => client.bind(),
    getUpdate: (link = client) => link.get("/update").then(toUpdateSnapshot, normalizeUpdateError),
    checkUpdate: (link = client) => link.post("/update/check").then(toUpdateSnapshot, normalizeUpdateError),
    installUpdate: (link = client) => beforeInstall().then(() => link.post("/update/install")).then(toInstallStart, normalizeUpdateError),
    cancelInstall: (link = client) => link.del("/update/install").catch(normalizeUpdateError),
    setChannel: (channel, link = client) =>
      link.put("/update/channel", { channel }).then(toUpdateSnapshot, normalizeUpdateError),
    reinstallUpdate: (link = client) =>
      beforeInstall().then(() => link.post("/update/reinstall", { confirm: true })).then(toInstallStart, normalizeUpdateError),
  };
}
