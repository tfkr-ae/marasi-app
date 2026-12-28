// The service's refusals as errors the frontend's helpers already read.
// errorCodes.js's codeIDs matches "<what>: <code> (<id>, <id>): <cause>" or
// "<what>: <code>: <cause>", so a ServiceError's text takes that shape:
// "<METHOD> <path>: <code>[ (<ids>)]: <message>".
//
// Most codes pass through as the service names them. `renames` lists the
// refusals the app knew by another code; add a row when a page needs one.

/** A refused control API call. `code` is the code the frontend reads. */
export class ServiceError extends Error {
  constructor(message, { status, code, ids, body }) {
    super(message);
    this.name = "ServiceError";
    this.status = status;
    this.code = code;
    this.ids = ids;
    this.body = body;
  }
  toString() {
    return this.message;
  }
}

// Each row matches on the service code, method, path and status it names,
// and gives the app's code and the ids it names.
const renames = [
  // Another instance holds the project's lock.
  { code: "project_already_open", to: "project_locked" },
  // A held item already forwarded, dropped or abandoned.
  { method: "POST", path: /^\/checkpoint\/([^/]+)\/(?:forward|drop)$/, status: 404, to: "checkpoint_gone", ids: (m) => [m[1]] },
  // The entry was no longer in the launchpad (the service can't tell it
  // apart from a launchpad that's gone).
  { method: "DELETE", path: /^\/launchpad\/[^/]+\/link\/[^/]+$/, status: 404, to: "not_linked" },
  // A moved entry was no longer in the source launchpad (likewise).
  { method: "POST", path: /^\/launchpad\/[^/]+\/move$/, status: 404, to: "not_linked" },
];

// The ids a refusal's body names, by code.
function bodyIDs(code, body) {
  if (code === "launch_pending") return body?.request_ids ?? [];
  if (code === "selection_incomplete") return body?.jobs ?? [];
  return [];
}

/**
 * `what` (a call or a step) was bound to a connection the client has since
 * left (client.js's bind(), boundAction.js). Its caller stops there, quietly:
 * never a failure the user sees.
 */
export function superseded(what) {
  return new ServiceError(`${what}: superseded: the connection changed`, { code: "superseded", ids: [] });
}

/**
 * `what` was for a project or an instance the app has left: `code` is
 * "project_changed" or "connection_changed". Unlike superseded, its caller says so.
 */
export const placeLeft = (what, code) => new ServiceError(`${what}: ${code}: the app has left it`, { code, ids: [] });

/** Whether `err` is a bound request the connection change superseded. */
export const isSuperseded = (err) => err?.code === "superseded";

/**
 * `what` was cancelled by its caller's AbortSignal (a newer query, sort,
 * selection or project switch replaced it). Callers drop it quietly.
 */
export function aborted(what) {
  return new ServiceError(`${what}: aborted: the request was cancelled`, { code: "aborted", ids: [] });
}

/** Whether `err` is a request cancelled by an AbortSignal. */
export const isAborted = (err) => err?.code === "aborted" || err?.name === "AbortError";

/**
 * The request to `url` never got an answer: fetch rejected (a refused or
 * blocked connection, such as macOS ATS, reads only "Load failed") or the
 * wait ran out. Its text names the address alone, since it shows as is in
 * the connection's details and banner.
 */
export function unreachable(url, cause, { timedOut = false } = {}) {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {}
  const message = timedOut ? `No answer from ${host}` : `Couldn't reach ${host}`;
  const err = new ServiceError(message, { code: timedOut ? "timeout" : "unreachable", ids: [] });
  err.cause = cause;
  return err;
}

/** Builds the ServiceError for `method path` answered `status` with `body`. */
export function serviceError({ method, path, status, body, text = "" }) {
  const what = `${method} ${path}`;
  const serviceCode = typeof body?.error === "string" ? body.error : "http_error";
  let code = serviceCode;
  let ids = bodyIDs(serviceCode, body);
  const bare = path.split("?")[0];
  for (const rename of renames) {
    if (rename.code && rename.code !== serviceCode) continue;
    if (rename.method && rename.method !== method) continue;
    if (rename.status && rename.status !== status) continue;
    const match = rename.path ? rename.path.exec(bare) : [];
    if (!match) continue;
    code = rename.to;
    ids = rename.ids ? rename.ids(match) : [];
    break;
  }
  const detail = body ? body.message : text.trim();
  const cause = detail || `HTTP ${status}`;
  const named = ids.length ? `${code} (${ids.join(", ")})` : code;
  const message = code === "http_error" ? `${what}: ${named}: HTTP ${status}${detail ? ` ${detail}` : ""}` : `${what}: ${named}: ${cause}`;
  return new ServiceError(message, { status, code, ids, body });
}

/**
 * User-facing message for a failed control API call, without raw HTTP method,
 * route path, status, or error-code prefixes. Uses the service's own message
 * when present, or the already-friendly unreachable/timeout text, else `fallback`.
 */
export function serviceErrorMessage(err, fallback = "Request failed") {
  const bodyMessage = typeof err?.body?.message === "string" ? err.body.message.trim() : "";
  if (bodyMessage) return bodyMessage;
  if (err?.code === "unreachable" || err?.code === "timeout") {
    return err.message || fallback;
  }
  return fallback;
}
