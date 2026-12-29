// Marasi project document store API adapter for tool documents (Drawings and
// Recipes) under owner client / marasi-app. Maps Marasi's snake_case payloads
// to the shape toolDocuments.js keeps.

export const DOCUMENT_OWNER_PATH = "/documents/client/marasi-app";
export const DOCUMENT_KINDS = Object.freeze({
  drawing: "marasi-app.drawing",
  recipe: "marasi-app.recipe",
});
export const DATA_VERSION = 1;

const LIST_LIMIT = 500;

/** Maps a Marasi DocumentMetadata object to camelCase fields. */
export function toDocumentMeta(item) {
  return {
    id: item.id,
    kind: item.kind,
    name: item.name,
    revision: item.revision,
    dataVersion: item.data_version ?? DATA_VERSION,
    bodySize: item.body_size ?? 0,
    attachmentCount: item.attachment_count ?? 0,
    createdAt: item.created_at ?? null,
    updatedAt: item.updated_at ?? null,
  };
}

/** Maps a full Marasi Document object (metadata + JSON body). */
export function toDocument(item) {
  return {
    ...toDocumentMeta(item),
    body: item.body ?? null,
  };
}

/** Maps a Marasi DocumentAttachmentMetadata object to camelCase fields. */
export function toAttachmentMeta(item) {
  return {
    id: item.id,
    documentId: item.document_id,
    filename: item.filename,
    mimeType: item.mime_type,
    size: item.size ?? 0,
    createdAt: item.created_at ?? null,
  };
}

function ifMatchHeaders(revision) {
  return revision != null ? { headers: { "If-Match": `"${revision}"` } } : undefined;
}

export function createToolDocumentsApi(client) {
  const docPath = (id) => `${DOCUMENT_OWNER_PATH}/${encodeURIComponent(id)}`;

  return {
    /** Captures a connection-bound handle from the underlying service client. */
    bind: () => client.bind?.(),

    /** Lists all metadata entries for `serviceKind`, paginating until exhausted. */
    async listMetadata(serviceKind, link = client) {
      const items = [];
      let cursor = null;
      do {
        const query = { kind: serviceKind, include_body: "false", limit: LIST_LIMIT };
        if (cursor) query.cursor = cursor;
        const page = await link.get(DOCUMENT_OWNER_PATH, query);
        for (const item of page?.items ?? []) items.push(toDocumentMeta(item));
        cursor = page?.next_cursor || null;
      } while (cursor);
      return items;
    },

    /** Reads one Document with its JSON body. */
    async get(id, link = client) {
      return toDocument(await link.get(docPath(id)));
    },

    /** Creates a new Document with `data_version: 1`. */
    async create({ kind, name, body, dataVersion = DATA_VERSION }, link = client) {
      return toDocument(
        await link.post(DOCUMENT_OWNER_PATH, {
          kind,
          name,
          body,
          data_version: dataVersion,
        }),
      );
    },

    /** Updates an existing Document body (and optional name), with optional If-Match revision. */
    async update(id, { body, name, dataVersion = DATA_VERSION, revision } = {}, link = client) {
      const payload = { body, data_version: dataVersion };
      if (name !== undefined) payload.name = name;
      return toDocument(await link.put(docPath(id), payload, undefined, ifMatchHeaders(revision)));
    },

    /** Renames an existing Document without replacing its body, with optional If-Match revision. */
    async rename(id, name, { revision } = {}, link = client) {
      return toDocumentMeta(
        await link.post(`${docPath(id)}/rename`, { name }, undefined, ifMatchHeaders(revision)),
      );
    },

    /** Deletes a Document by id. */
    async remove(id, link = client) {
      return link.del(docPath(id));
    },

    /** Lists immutable Document attachments on `id`. */
    async listAttachments(id, link = client) {
      const res = await link.get(`${docPath(id)}/attachments`);
      return (res?.items ?? []).map(toAttachmentMeta);
    },

    /** Uploads raw bytes as an immutable Document attachment on `id`. */
    async createAttachment(id, { filename, contentType, bytes }, link = client) {
      return toAttachmentMeta(
        await link.request("POST", `${docPath(id)}/attachments`, {
          query: { filename },
          raw: bytes,
          contentType,
        }),
      );
    },

    /** Downloads raw bytes (`Uint8Array`) of a Document attachment on `id`. */
    async getAttachmentContent(id, attachmentId, link = client) {
      return link.request(
        "GET",
        `${docPath(id)}/attachments/${encodeURIComponent(attachmentId)}/content`,
        { as: "bytes" },
      );
    },

    /** Deletes an immutable Document attachment from `id`. */
    async deleteAttachment(id, attachmentId, link = client) {
      return link.del(`${docPath(id)}/attachments/${encodeURIComponent(attachmentId)}`);
    },
  };
}
