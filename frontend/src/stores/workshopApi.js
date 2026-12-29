// Workshop Bench API adapter over the Marasi service client (marasi#172 wire contract):
// project & library snippets CRUD, cancellable script runs + history,
// Bench hook attach/detach/status + session history, and JSON POST /rigs for Promote to Rig.

import { toExtension } from "./extensionsApi.js";

/** Maps a snippet response object into the frontend shape. */
export function toSnippet(raw, scope) {
  return {
    id: raw.id,
    name: raw.name ?? "",
    kind: raw.kind === "hook" ? "hook" : "script",
    code: raw.code ?? "",
    scope: scope ?? raw.scope ?? "project",
    createdAt: raw.created_at ?? "",
    updatedAt: raw.updated_at ?? "",
  };
}

/** Maps a Workshop run or hook log entry. */
export function toLogEntry(raw) {
  return {
    time: raw?.time ?? "",
    level: raw?.level ?? "info",
    source: raw?.source ?? "",
    text: raw?.text ?? "",
  };
}

/** Maps a Workshop script run record. */
export function toRun(raw) {
  return {
    id: raw.id,
    snippetId: raw.snippet_id ?? null,
    snippetName: raw.snippet_name ?? "",
    scope: raw.scope ?? "project",
    codeSnapshot: raw.code_snapshot ?? "",
    status: raw.status ?? "ok",
    durationMs: raw.duration_ms ?? 0,
    result: raw.result ?? null,
    error: raw.error ?? "",
    logs: Array.isArray(raw.logs) ? raw.logs.map(toLogEntry) : [],
    startedAt: raw.started_at ?? "",
  };
}

/** Maps a persisted or active Bench hook session record. */
export function toHookSession(raw) {
  return {
    id: raw.id,
    snippetId: raw.snippet_id ?? null,
    snippetName: raw.snippet_name ?? "",
    scope: raw.scope ?? "project",
    attachedAt: raw.attached_at ?? "",
    detachedAt: raw.detached_at ?? null,
    hits: raw.hits ?? 0,
    errors: raw.errors ?? 0,
    logs: Array.isArray(raw.logs) ? raw.logs.map(toLogEntry) : [],
  };
}

/** Maps a GET /workshop/hook or workshop.hook.* SSE status payload. */
export function toHookStatus(raw) {
  return {
    status: raw?.status ?? "detached",
    snippetId: raw?.snippet_id ?? null,
    snippetName: raw?.snippet_name ?? "",
    scope: raw?.scope ?? "",
    codeDigest: raw?.code_digest ?? "",
    code: raw?.code ?? "",
    hooks: Array.isArray(raw?.hooks) ? [...raw.hooks] : [],
    session: raw?.session ? toHookSession(raw.session) : null,
  };
}

function projectHeaders(token) {
  return token ? { "X-Marasi-Project-Token": token } : {};
}

/** Builds the Workshop API over `client` (`lib/service/client.js`). */
export function createWorkshopApi(client) {
  const projectReq = (link, token, method, path, { headers, ...options } = {}) =>
    link.request(method, path, {
      ...options,
      headers: { ...headers, ...projectHeaders(token) },
    });

  return {
    bind: () => client.bind(),

    async project(link) {
      const status = await link.get("/service/status");
      return { path: status.project ?? "", token: status.project_token ?? "" };
    },

    // Project snippets
    async listSnippets(link, token, kind) {
      const query = kind ? { kind } : undefined;
      const res = await projectReq(link, token, "GET", "/workshop/snippets", { query });
      return (res.items ?? []).map((item) => toSnippet(item, "project"));
    },
    async createSnippet(link, token, { name, kind, code }) {
      const item = await projectReq(link, token, "POST", "/workshop/snippets", {
        body: { name, kind, code },
      });
      return toSnippet(item, "project");
    },
    async updateSnippet(link, token, id, patch) {
      const body = {};
      if (patch.name !== undefined) body.name = patch.name;
      if (patch.kind !== undefined) body.kind = patch.kind;
      if (patch.code !== undefined) body.code = patch.code;
      const item = await projectReq(link, token, "PUT", `/workshop/snippets/${id}`, { body });
      return toSnippet(item, "project");
    },
    deleteSnippet: (link, token, id) =>
      projectReq(link, token, "DELETE", `/workshop/snippets/${id}`),

    // Library snippets (instance-local marasi.db, no project token)
    async listLibrarySnippets(link, kind) {
      const query = kind ? { kind } : undefined;
      const res = await link.request("GET", "/workshop/library/snippets", { query });
      return (res.items ?? []).map((item) => toSnippet(item, "library"));
    },
    async createLibrarySnippet(link, { name, kind, code }) {
      const item = await link.request("POST", "/workshop/library/snippets", {
        body: { name, kind, code },
      });
      return toSnippet(item, "library");
    },
    async updateLibrarySnippet(link, id, patch) {
      const body = {};
      if (patch.name !== undefined) body.name = patch.name;
      if (patch.kind !== undefined) body.kind = patch.kind;
      if (patch.code !== undefined) body.code = patch.code;
      const item = await link.request("PUT", `/workshop/library/snippets/${id}`, { body });
      return toSnippet(item, "library");
    },
    deleteLibrarySnippet: (link, id) =>
      link.request("DELETE", `/workshop/library/snippets/${id}`),

    // Script execution & run history
    async runScript(link, token, { id, code, snippetId, scope, snippetName, timeoutMs } = {}) {
      const body = {};
      if (id) body.id = id;
      if (code !== undefined) body.code = code;
      if (snippetId) body.snippet_id = snippetId;
      if (scope) body.scope = scope;
      if (snippetName) body.snippet_name = snippetName;
      if (timeoutMs !== undefined) body.timeout_ms = timeoutMs;
      const res = await projectReq(link, token, "POST", "/workshop/run", { body });
      return toRun(res.run);
    },
    stopRun: (link, token, id) =>
      projectReq(link, token, "POST", `/workshop/run/${id}/stop`, { body: {} }),
    async listRuns(link, token, limit) {
      const query = limit ? { limit } : undefined;
      const res = await projectReq(link, token, "GET", "/workshop/runs", { query });
      return (res.items ?? []).map(toRun);
    },
    clearRuns: (link, token) => projectReq(link, token, "DELETE", "/workshop/runs"),

    // Bench hook & hook session history
    async getHook(link, token) {
      const res = await projectReq(link, token, "GET", "/workshop/hook");
      return toHookStatus(res);
    },
    async attachHook(link, token, { snippetId, scope, code, snippetName } = {}) {
      const body = {};
      if (snippetId) body.snippet_id = snippetId;
      if (scope) body.scope = scope;
      if (code !== undefined) body.code = code;
      if (snippetName) body.snippet_name = snippetName;
      const res = await projectReq(link, token, "POST", "/workshop/hook/attach", { body });
      return toHookStatus(res);
    },
    async detachHook(link, token) {
      const res = await projectReq(link, token, "POST", "/workshop/hook/detach", { body: {} });
      return toHookStatus(res);
    },
    async listHookSessions(link, token, limit) {
      const query = limit ? { limit } : undefined;
      const res = await projectReq(link, token, "GET", "/workshop/hook/sessions", { query });
      return (res.items ?? []).map(toHookSession);
    },
    clearHookSessions: (link, token) =>
      projectReq(link, token, "DELETE", "/workshop/hook/sessions"),

    // Promote to Rig (JSON files install on POST /rigs; approve: true marks development on server)
    async installRigFiles(link, token, { files, replace = false, approve = true, awaitApproval = false }) {
      const body = { files };
      if (replace) body.replace = true;
      if (approve) body.approve = true;
      if (awaitApproval) body.await_approval = true;
      const item = await projectReq(link, token, "POST", "/rigs", { body });
      return toExtension(item);
    },
  };
}
