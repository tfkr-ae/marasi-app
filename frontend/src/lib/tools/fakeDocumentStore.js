// In-memory fake Marasi document store (/documents/client/marasi-app) for the
// tool-documents persistence, attachment, multi-client sync, conflict, and
// fallback tests. Models Marasi's real route shapes, cursor pagination,
// revision increments, If-Match 412 preconditions, and 404 fallback.
import { serviceError, superseded } from "../service/errors.js";

export const DOCUMENT_OWNER_PATH = "/documents/client/marasi-app";
export const DRAWING_SERVICE_KIND = "marasi-app.drawing";
export const RECIPE_SERVICE_KIND = "marasi-app.recipe";

const makeUuid = (n) => `01980000-0000-7000-8000-${String(n).padStart(12, "0")}`;

function parseIfMatch(headers) {
  const raw = headers?.["If-Match"] ?? headers?.["if-match"];
  if (raw == null || raw === "") return null;
  const cleaned = String(raw).trim().replace(/^"|"$/g, "");
  const num = Number(cleaned);
  return Number.isInteger(num) && num > 0 ? num : NaN;
}

function metaOf(doc) {
  const { body, ...meta } = doc;
  return {
    ...meta,
    body_size: body === undefined ? 0 : Buffer.byteLength(JSON.stringify(body), "utf8"),
  };
}

/**
 * Creates a fake Marasi client document store supporting one or more bound
 * service clients (`store.connect()`).
 */
export function createFakeDocumentStore({ notFound = false, pageSize = 200 } = {}) {
  const docs = new Map();
  const writes = [];
  const clients = [];
  let nextSeq = 1;
  let clockMs = Date.parse("2026-12-30T10:00:00.000Z");
  let writeDelayMs = 0;
  let writeGate = null;

  const tickIso = () => {
    clockMs += 1000;
    return new Date(clockMs).toISOString();
  };

  const emit = (name, payload) => {
    for (const client of clients) client.emit(name, structuredClone(payload));
  };

  const store = {
    docs,
    writes,
    clients,
    notFound,
    pageSize,
    get writeDelayMs() {
      return writeDelayMs;
    },
    set writeDelayMs(ms) {
      writeDelayMs = ms;
    },

    /** Pauses the next write (`POST`/`PUT`/`DELETE`) until the returned `release()` is called. */
    holdNextWrite() {
      let release;
      let arrived;
      const entered = new Promise((resolve) => (arrived = resolve));
      const gate = new Promise((resolve) => (release = resolve));
      writeGate = { gate, arrived };
      return { entered, release };
    },

    /** Seeds a saved Document directly (optionally with explicit timestamps/revision). */
    seed({
      id = makeUuid(nextSeq++),
      kind,
      name,
      body,
      revision = 1,
      data_version = 1,
      created_at = tickIso(),
      updated_at = created_at,
      attachment_count = 0,
    }) {
      const doc = {
        id,
        owner_type: "client",
        owner_id: "marasi-app",
        kind,
        name,
        revision,
        data_version,
        attachment_count,
        created_at,
        updated_at,
        body: structuredClone(body),
      };
      docs.set(id, doc);
      return structuredClone(doc);
    },

    /** Creates a fake service client connected to this document store. */
    connect() {
      const calls = [];
      const listeners = new Map();
      let generation = 0;

      const waitIfGated = async () => {
        if (writeGate) {
          const current = writeGate;
          writeGate = null;
          current.arrived();
          await current.gate;
        }
        if (writeDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, writeDelayMs));
        }
      };

      const fail = (method, path, status, body) => {
        throw serviceError({ method, path, status, body });
      };

      async function request(method, path, { query = {}, body, raw, headers = {} } = {}) {
        calls.push({
          method,
          path,
          query: structuredClone(query),
          body: body !== undefined ? structuredClone(body) : undefined,
          ...(Object.keys(headers).length ? { headers: { ...headers } } : {}),
        });

        if (!path.startsWith(DOCUMENT_OWNER_PATH)) {
          fail(method, path, 404, { error: "not_found", message: "Not found" });
        }
        if (store.notFound) {
          fail(method, path, 404, { error: "not_found", message: "Not found" });
        }

        const suffix = path.slice(DOCUMENT_OWNER_PATH.length);

        // GET /documents/client/marasi-app
        if (method === "GET" && (suffix === "" || suffix === "/")) {
          const kind = query.kind;
          const includeBody = String(query.include_body ?? "false") === "true";
          const limit = Math.min(Number(query.limit ?? 200), store.pageSize);
          // Match Marasi's default order (updated_at desc, id desc) so clients MUST sort by created_at themselves.
          const all = [...docs.values()]
            .filter((doc) => !kind || doc.kind === kind)
            .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id));
          const offset = Number(query.cursor ?? 0);
          const slice = all.slice(offset, offset + limit);
          const nextCursor = offset + limit < all.length ? String(offset + limit) : null;
          return {
            items: slice.map((doc) =>
              includeBody ? structuredClone({ ...metaOf(doc), body: doc.body }) : structuredClone(metaOf(doc)),
            ),
            next_cursor: nextCursor,
          };
        }

        // POST /documents/client/marasi-app
        if (method === "POST" && (suffix === "" || suffix === "/")) {
          await waitIfGated();
          const input = body ?? {};
          if (!input.kind || !String(input.name ?? "").trim()) {
            fail(method, path, 400, { error: "bad_request", message: "kind and name are required" });
          }
          if (input.data_version === null) {
            fail(method, path, 400, { error: "bad_request", message: "data_version cannot be null" });
          }
          const now = tickIso();
          const doc = {
            id: makeUuid(nextSeq++),
            owner_type: "client",
            owner_id: "marasi-app",
            kind: input.kind,
            name: String(input.name).trim(),
            revision: 1,
            data_version: input.data_version ?? 1,
            attachment_count: 0,
            created_at: now,
            updated_at: now,
            body: structuredClone(input.body),
          };
          docs.set(doc.id, doc);
          writes.push({ method: "POST", id: doc.id, name: doc.name, kind: doc.kind, body: structuredClone(doc.body) });
          const full = structuredClone({ ...metaOf(doc), body: doc.body });
          emit("document.created", metaOf(doc));
          return full;
        }

        // POST /documents/client/marasi-app/{id}/rename
        const renameMatch = /^\/([^/]+)\/rename$/.exec(suffix);
        if (method === "POST" && renameMatch) {
          await waitIfGated();
          const id = decodeURIComponent(renameMatch[1]);
          const existing = docs.get(id);
          if (!existing) fail(method, path, 404, { error: "not_found", message: "Document not found" });
          const ifMatch = parseIfMatch(headers);
          if (ifMatch !== null && ifMatch !== existing.revision) {
            fail(method, path, 412, {
              error: "revision_conflict",
              message: "Document revision mismatch",
              revision: existing.revision,
            });
          }
          const name = String(body?.name ?? "").trim();
          if (!name) fail(method, path, 400, { error: "bad_request", message: "name is required" });
          const updated = {
            ...existing,
            name,
            revision: existing.revision + 1,
            updated_at: tickIso(),
          };
          docs.set(id, updated);
          writes.push({ method: "RENAME", id, name, revision: updated.revision });
          const meta = structuredClone(metaOf(updated));
          emit("document.updated", meta);
          return meta;
        }

        // /documents/client/marasi-app/{id}
        const idMatch = /^\/([^/]+)$/.exec(suffix);
        if (idMatch) {
          const id = decodeURIComponent(idMatch[1]);
          if (method === "GET") {
            const existing = docs.get(id);
            if (!existing) fail(method, path, 404, { error: "not_found", message: "Document not found" });
            return structuredClone({ ...metaOf(existing), body: existing.body });
          }
          if (method === "PUT") {
            await waitIfGated();
            const existing = docs.get(id);
            if (!existing) fail(method, path, 404, { error: "not_found", message: "Document not found" });
            const input = body ?? {};
            if (input.name === null || input.data_version === null) {
              fail(method, path, 400, { error: "bad_request", message: "null optional field is not allowed" });
            }
            const ifMatch = parseIfMatch(headers);
            if (ifMatch !== null && ifMatch !== existing.revision) {
              fail(method, path, 412, {
                error: "revision_conflict",
                message: "Document revision mismatch",
                revision: existing.revision,
              });
            }
            const nextName = input.name !== undefined ? String(input.name).trim() : existing.name;
            if (!nextName) fail(method, path, 400, { error: "bad_request", message: "name cannot be empty" });
            const updated = {
              ...existing,
              name: nextName,
              body: structuredClone(input.body),
              data_version: input.data_version ?? existing.data_version,
              revision: existing.revision + 1,
              updated_at: tickIso(),
            };
            docs.set(id, updated);
            writes.push({
              method: "PUT",
              id,
              name: updated.name,
              revision: updated.revision,
              body: structuredClone(updated.body),
            });
            const full = structuredClone({ ...metaOf(updated), body: updated.body });
            emit("document.updated", metaOf(updated));
            return full;
          }
          if (method === "DELETE") {
            await waitIfGated();
            const existing = docs.get(id);
            if (!existing) fail(method, path, 404, { error: "not_found", message: "Document not found" });
            docs.delete(id);
            writes.push({ method: "DELETE", id });
            emit("document.deleted", {
              id,
              owner_type: "client",
              owner_id: "marasi-app",
              kind: existing.kind,
            });
            return { id };
          }
        }

        fail(method, path, 404, { error: "not_found", message: "Not found" });
      }

      const client = {
        calls,
        request,
        get: (path, query, options) => request("GET", path, { ...options, query }),
        post: (path, body, query, options) => request("POST", path, { ...options, body, query }),
        put: (path, body, query, options) => request("PUT", path, { ...options, body, query }),
        del: (path, body, query, options) => request("DELETE", path, { ...options, body, query }),
        leave: () => {
          generation++;
        },
        on(name, handler) {
          if (!listeners.has(name)) listeners.set(name, new Set());
          listeners.get(name).add(handler);
          return () => listeners.get(name)?.delete(handler);
        },
        emit(name, payload) {
          for (const handler of listeners.get(name) ?? []) handler(payload);
        },
        bind() {
          const mine = generation;
          const live = () => mine === generation;
          const wrap =
            (key, method) =>
            async (path, ...args) => {
              if (!live()) throw superseded(`${method} ${path}`);
              const result = await client[key](path, ...args);
              if (!live()) throw superseded(`${method} ${path}`);
              return result;
            };
          return {
            live,
            request: async (method, path, options) => {
              if (!live()) throw superseded(`${method} ${path}`);
              const result = await client.request(method, path, options);
              if (!live()) throw superseded(`${method} ${path}`);
              return result;
            },
            get: wrap("get", "GET"),
            post: wrap("post", "POST"),
            put: wrap("put", "PUT"),
            del: wrap("del", "DELETE"),
          };
        },
      };

      clients.push(client);
      return client;
    },
  };

  return store;
}
