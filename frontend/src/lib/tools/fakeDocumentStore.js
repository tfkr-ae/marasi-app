// In-memory fake Marasi document store (/documents/client/marasi-app) for the
// tool-documents persistence, attachment, multi-client sync, conflict, and
// fallback tests. Models Marasi's real route shapes, cursor pagination,
// revision increments, If-Match 412 preconditions, and 404 fallback.
import { serviceError, superseded } from "../service/errors.js";

export const DOCUMENT_OWNER_PATH = "/documents/client/marasi-app";
export const DRAWING_SERVICE_KIND = "marasi-app.drawing";
export const RECIPE_SERVICE_KIND = "marasi-app.recipe";
export const MAX_DOCUMENT_BODY_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

const makeUuid = (n) => `01980000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const makeAttUuid = (n) => `01980000-0000-7000-9000-${String(n).padStart(12, "0")}`;

function parseIfMatch(headers) {
  const raw = headers?.["If-Match"] ?? headers?.["if-match"];
  if (raw == null || raw === "") return null;
  const cleaned = String(raw).trim().replace(/^"|"$/g, "");
  const num = Number(cleaned);
  return Number.isInteger(num) && num > 0 ? num : NaN;
}

function attMetaOf(att) {
  const { bytes, ...meta } = att;
  return { ...meta };
}

function toUint8Array(raw) {
  if (raw == null) return new Uint8Array(0);
  if (raw instanceof Uint8Array) return new Uint8Array(raw);
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw.slice(0));
  if (typeof raw === "string") return new Uint8Array(Buffer.from(raw, "utf8"));
  return new Uint8Array(raw);
}

/**
 * Creates a fake Marasi client document store supporting one or more bound
 * service clients (`store.connect()`).
 */
export function createFakeDocumentStore({
  notFound = false,
  pageSize = 200,
  maxBodyBytes = MAX_DOCUMENT_BODY_BYTES,
  maxAttachmentBytes = MAX_ATTACHMENT_BYTES,
} = {}) {
  const docs = new Map();
  const attachmentsByDoc = new Map();
  const writes = [];
  const attachmentWrites = [];
  const clients = [];
  let nextSeq = 1;
  let nextAttSeq = 1;
  let clockMs = Date.parse("2026-12-30T10:00:00.000Z");
  let writeDelayMs = 0;
  let writeGate = null;

  const metaOf = (doc) => {
    const { body, ...meta } = doc;
    const attMap = attachmentsByDoc.get(doc.id);
    return {
      ...meta,
      attachment_count: attMap ? attMap.size : meta.attachment_count ?? 0,
      body_size: body === undefined ? 0 : Buffer.byteLength(JSON.stringify(body), "utf8"),
    };
  };

  const tickIso = () => {
    clockMs += 1000;
    return new Date(clockMs).toISOString();
  };

  const emit = (name, payload) => {
    for (const client of clients) client.emit(name, structuredClone(payload));
  };

  const store = {
    docs,
    attachmentsByDoc,
    writes,
    attachmentWrites,
    clients,
    notFound,
    pageSize,
    maxBodyBytes,
    maxAttachmentBytes,
    beforeRequest: null,
    get writeDelayMs() {
      return writeDelayMs;
    },
    set writeDelayMs(ms) {
      writeDelayMs = ms;
    },

    /** Returns all current attachments stored on `docId` (with copied bytes). */
    attachmentsOf(docId) {
      const map = attachmentsByDoc.get(docId);
      if (!map) return [];
      return [...map.values()].map((att) => ({ ...attMetaOf(att), bytes: new Uint8Array(att.bytes) }));
    },

    /** Seeds a Document attachment directly onto an existing Document. */
    seedAttachment(
      docId,
      {
        id = makeAttUuid(nextAttSeq++),
        filename,
        mime_type = "application/octet-stream",
        bytes,
        created_at = tickIso(),
      },
    ) {
      const doc = docs.get(docId);
      if (!doc) throw new Error(`Cannot seed attachment on missing document ${docId}`);
      const data = toUint8Array(bytes);
      const att = {
        id,
        document_id: docId,
        filename,
        mime_type,
        size: data.byteLength,
        created_at,
        bytes: data,
      };
      if (!attachmentsByDoc.has(docId)) attachmentsByDoc.set(docId, new Map());
      attachmentsByDoc.get(docId).set(id, att);
      doc.attachment_count = attachmentsByDoc.get(docId).size;
      return { ...attMetaOf(att), bytes: new Uint8Array(data) };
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

      async function request(method, path, { query = {}, body, raw, contentType, headers = {} } = {}) {
        calls.push({
          method,
          path,
          query: structuredClone(query),
          body: body !== undefined ? structuredClone(body) : undefined,
          ...(raw !== undefined ? { rawSize: raw?.byteLength ?? 0 } : {}),
          ...(contentType ? { contentType } : {}),
          ...(Object.keys(headers).length ? { headers: { ...headers } } : {}),
        });

        if (store.beforeRequest) {
          await store.beforeRequest({ method, path, query, body, raw, contentType, headers });
        }

        if (!path.startsWith(DOCUMENT_OWNER_PATH)) {
          fail(method, path, 404, { error: "not_found", message: "Not found" });
        }
        if (store.notFound) {
          fail(method, path, 404, { error: "not_found", message: "Not found" });
        }

        const suffix = path.slice(DOCUMENT_OWNER_PATH.length);

        const enforceBodyLimit = (payloadBody) => {
          const size = Buffer.byteLength(JSON.stringify(payloadBody ?? null), "utf8");
          if (size > store.maxBodyBytes) {
            fail(method, path, 413, {
              error: "document_too_large",
              message: "Document body exceeds maximum size",
            });
          }
        };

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
          enforceBodyLimit(input.body);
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

        // /documents/client/marasi-app/{id}/attachments/{attId}/content
        const attContentMatch = /^\/([^/]+)\/attachments\/([^/]+)\/content$/.exec(suffix);
        if (method === "GET" && attContentMatch) {
          const id = decodeURIComponent(attContentMatch[1]);
          const attId = decodeURIComponent(attContentMatch[2]);
          const att = attachmentsByDoc.get(id)?.get(attId);
          if (!docs.has(id) || !att) {
            fail(method, path, 404, { error: "not_found", message: "Attachment not found" });
          }
          return new Uint8Array(att.bytes);
        }

        // /documents/client/marasi-app/{id}/attachments/{attId}
        const attItemMatch = /^\/([^/]+)\/attachments\/([^/]+)$/.exec(suffix);
        if (attItemMatch) {
          const id = decodeURIComponent(attItemMatch[1]);
          const attId = decodeURIComponent(attItemMatch[2]);
          const doc = docs.get(id);
          const attMap = attachmentsByDoc.get(id);
          const att = attMap?.get(attId);
          if (method === "GET") {
            if (!doc || !att) fail(method, path, 404, { error: "not_found", message: "Attachment not found" });
            return structuredClone(attMetaOf(att));
          }
          if (method === "DELETE") {
            if (!doc || !att) fail(method, path, 404, { error: "not_found", message: "Attachment not found" });
            attMap.delete(attId);
            attachmentWrites.push({ method: "DELETE", documentId: id, id: attId });
            emit("document.attachment.deleted", {
              id: attId,
              document_id: id,
              owner_type: "client",
              owner_id: "marasi-app",
              kind: doc.kind,
            });
            return { id: attId, document_id: id };
          }
        }

        // /documents/client/marasi-app/{id}/attachments
        const attListMatch = /^\/([^/]+)\/attachments$/.exec(suffix);
        if (attListMatch) {
          const id = decodeURIComponent(attListMatch[1]);
          const doc = docs.get(id);
          if (method === "GET") {
            if (!doc) fail(method, path, 404, { error: "not_found", message: "Document not found" });
            const items = [...(attachmentsByDoc.get(id)?.values() ?? [])].map((att) => structuredClone(attMetaOf(att)));
            return { items };
          }
          if (method === "POST") {
            if (!doc) fail(method, path, 404, { error: "not_found", message: "Document not found" });
            const filename = String(query.filename ?? "").trim();
            if (!filename || /[/\\]/.test(filename)) {
              fail(method, path, 400, { error: "bad_request", message: "filename is required" });
            }
            const bytes = toUint8Array(raw);
            if (bytes.byteLength > store.maxAttachmentBytes) {
              fail(method, path, 413, {
                error: "attachment_too_large",
                message: "Attachment exceeds maximum size",
              });
            }
            const mimeType =
              String(contentType || headers["Content-Type"] || headers["content-type"] || "application/octet-stream").trim() ||
              "application/octet-stream";
            const att = {
              id: makeAttUuid(nextAttSeq++),
              document_id: id,
              filename,
              mime_type: mimeType,
              size: bytes.byteLength,
              created_at: tickIso(),
              bytes,
            };
            if (!attachmentsByDoc.has(id)) attachmentsByDoc.set(id, new Map());
            attachmentsByDoc.get(id).set(att.id, att);
            attachmentWrites.push({
              method: "POST",
              documentId: id,
              id: att.id,
              filename: att.filename,
              mimeType: att.mime_type,
              size: att.size,
            });
            const meta = attMetaOf(att);
            emit("document.attachment.created", {
              ...meta,
              owner_type: "client",
              owner_id: "marasi-app",
              kind: doc.kind,
            });
            return structuredClone(meta);
          }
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
            enforceBodyLimit(input.body);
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
            attachmentsByDoc.delete(id);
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
