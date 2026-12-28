// The extension's own Documents. Marasi's Lua API names the methods, arguments
// and results. The owner in every address is the extension the bridge was
// opened for, never one the interface names.
import { boolean, bytes, fields, filled, id, integer, json, listOf, mimeType, revision, string, whole } from "../arguments.js";
import { refuse } from "../refusal.js";
import { send } from "../request.js";
import { toDocument, utc } from "../shapes.js";
import { SETTINGS_KIND } from "../../../../stores/extensionsApi.js";

/** The kind of the Documents that hold the SDK's stores (stores/createInterfaceStores.js). */
export const STORE_KIND = "marasi.store";

// The kinds these methods read but never write, and why.
const RESERVED = new Map([
  [SETTINGS_KIND, "Only the researcher can change extension settings"],
  [STORE_KIND, "A store's Document changes only through marasi.store"],
]);
const MAX_IDS = 50;

const LIST = { kind: string, cursor: string, include_body: boolean, limit: integer };
// Null is a body too.
const body = Object.assign((value, what) => json(value, what), { takesNull: true });
const CREATE = { name: string, body, data_version: integer };
const UPDATE = { ...CREATE, if_match: revision };
const FILE = { filename: filled, mime_type: mimeType, data: bytes };

const EVENTS = new Set(["created", "updated", "deleted", "attachment.created", "attachment.deleted"]);

const own = (mount) => `/documents/extension/${mount.id}`;
const at = (mount, doc) => `${own(mount)}/${id(doc, "id")}`;
const file = (mount, doc, attachment) => `${at(mount, doc)}/attachments/${id(attachment, "attachment_id")}`;
const toFile = (meta) => ({ ...meta, created_at: utc(meta.created_at) });
const over = (revision) => (revision ? { "If-Match": revision } : undefined);

function writable(kind) {
  if (RESERVED.has(kind)) throw refuse("reserved_document", RESERVED.get(kind));
}
// A Document's kind never changes, so this still holds when the write goes out.
async function writableDocument(mount, path) {
  writable((await send(mount, "GET", path)).kind);
}

const open = (run) => ({ permission: null, run });

export const documents = {
  operations: {
    "documents.list": open(async (mount, kind, options) => {
      const byKind = typeof kind === "string";
      const query = fields((byKind ? null : kind) ?? options, LIST);
      if (byKind) query.kind = kind;
      if (query.limit !== undefined) whole(1, query.include_body ? 100 : 500)(query.limit, "limit");
      const { items, next_cursor } = await send(mount, "GET", own(mount), { query });
      return { items: items.map(toDocument), next_cursor };
    }),
    "documents.get": open(async (mount, doc) => toDocument(await send(mount, "GET", at(mount, doc)))),
    "documents.batch_get": open(async (mount, docs) => {
      const ids = listOf(id)(docs, "ids");
      if (ids.length > MAX_IDS) throw refuse("invalid_argument", `ids must name at most ${MAX_IDS}`);
      return (await send(mount, "POST", `${own(mount)}/batch-get`, { body: { ids } })).items.map(toDocument);
    }),
    "documents.create": open(async (mount, kind, options) => {
      writable(string(kind, "kind"));
      const given = fields(options, CREATE, { required: ["name", "body"] });
      return toDocument(await send(mount, "POST", own(mount), { body: { kind, ...given } }));
    }),
    "documents.update": open(async (mount, doc, options) => {
      const path = at(mount, doc);
      const { if_match, ...given } = fields(options, UPDATE, { required: ["body"] });
      await writableDocument(mount, path);
      return toDocument(await send(mount, "PUT", path, { body: given, headers: over(if_match) }));
    }),
    "documents.rename": open(async (mount, doc, name, options) => {
      const path = at(mount, doc);
      const given = { name: string(name, "name") };
      // The revision can also come by itself.
      const { if_match } = fields(["number", "string"].includes(typeof options) ? { if_match: options } : options, { if_match: revision });
      await writableDocument(mount, path);
      return toDocument(await send(mount, "POST", `${path}/rename`, { body: given, headers: over(if_match) }));
    }),
    "documents.delete": open(async (mount, doc) => {
      const path = at(mount, doc);
      await writableDocument(mount, path);
      return send(mount, "DELETE", path);
    }),
    "documents.list_attachments": open(async (mount, doc) => (await send(mount, "GET", `${at(mount, doc)}/attachments`)).items.map(toFile)),
    "documents.get_attachment": open(async (mount, doc, attachment) => {
      const path = file(mount, doc, attachment);
      const [meta, data] = await Promise.all([send(mount, "GET", path), send(mount, "GET", `${path}/content`, { as: "bytes" })]);
      return { ...toFile(meta), data };
    }),
    "documents.create_attachment": open(async (mount, doc, options) => {
      const path = at(mount, doc);
      const { filename, mime_type, data } = fields(options, FILE, { required: ["filename", "data"] });
      await writableDocument(mount, path);
      return toFile(await send(mount, "POST", `${path}/attachments`, { query: { filename }, raw: data, contentType: mime_type }));
    }),
    "documents.delete_attachment": open(async (mount, doc, attachment) => {
      const path = file(mount, doc, attachment);
      await writableDocument(mount, at(mount, doc));
      return send(mount, "DELETE", path);
    }),
  },
  sources: {
    documents: {
      permission: null,
      listen(mount, name, forward) {
        if (!EVENTS.has(name)) throw refuse("unknown_event", `documents has no event ${name}, only: ${[...EVENTS].join(", ")}`);
        return mount.app.service.on(`document.${name}`, (event) => event.owner_type === "extension" && event.owner_id === mount.id && forward(event));
      },
    },
  },
};
