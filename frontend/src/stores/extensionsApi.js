// The Extensions page's api over the service client: the open project and its
// Project token, the /extensions routes with the tokens a call carries, and
// an extension's Documents, mapped to the shape createExtensionsStore keeps.

import { isSuperseded } from "../lib/service/errors.js";

/** The Document kind that holds an extension's settings, which Marasi reads. */
export const SETTINGS_KIND = "marasi.settings";
const SETTINGS_NAME = "Extension settings";

const DOCUMENT_PAGE = 500;

/**
 * An installation, from GET /extensions, an answer or an extension.* event.
 * `token` is its Extension token, "" unless it runs. `replacedPermissions`
 * is null when no approved version was replaced here, so nothing is new.
 */
export function toExtension(item) {
  return {
    id: item.id,
    name: item.name,
    packageId: item.package_id ?? "",
    version: item.version ?? "",
    author: item.author ?? "",
    description: item.description ?? "",
    /** "enabled", "disabled", "untrusted", "error" or "removed". */
    status: item.status,
    trustReason: item.trust_reason ?? "",
    enabled: item.enabled === true,
    digest: item.digest ?? "",
    token: item.extension_token ?? "",
    permissions: item.permissions ?? [],
    replacedPermissions: item.replaced_permissions ?? null,
    error: item.error_message ?? "",
    differsFromLibrary: item.differs_from_library === true,
    libraryVersion: item.library_version ?? "",
    /** When it was last installed, replaced or removed. */
    updatedAt: item.updated_at ?? "",
  };
}

/** A library package, with what it shares with an installation named as in toExtension and toDetails. */
export function toPackage({ package_id, version, digest, manifest, index, auto_include }) {
  return {
    packageId: package_id,
    name: manifest?.name ?? package_id,
    version: version ?? "",
    author: manifest?.author ?? "",
    description: manifest?.description ?? "",
    digest: digest ?? "",
    permissions: manifest?.permissions ?? [],
    manifest: manifest ?? null,
    index: index ?? null,
    autoInclude: auto_include === true,
  };
}

/**
 * What only GET /extensions/{id} and a write's answer hold: `manifest`,
 * `index` and the current value of each setting. `importedData` is what came
 * with an extension that waits for approval, or null.
 */
export function toDetails(item) {
  return {
    manifest: item.manifest ?? null,
    index: item.index ?? null,
    settings: item.settings ?? {},
    importedData: item.imported_data ?? null,
  };
}

/** A log line, from GET /extensions/{id}/logs or extension.log. */
export const toLine = ({ time, level, source, text }) => ({ time, level, source, text });

const secretsPath = (packageId) => `/extensions/library/${packageId}/secrets`;

function headersOf({ project = "", extension = "" } = {}) {
  return {
    ...(project ? { "X-Marasi-Project-Token": project } : {}),
    ...(extension ? { "X-Marasi-Extension-Token": extension } : {}),
  };
}

/** A Document's `{id, revision}`, or null for none. */
export const toDocument = (doc) => (doc ? { id: doc.id, revision: doc.revision } : null);

/**
 * The write that makes `values` the saved settings of `id`: over `doc`
 * (settingsDocument) while it is still at that revision, or a first one.
 */
export function settingsWrite(id, doc, values) {
  const path = `/documents/extension/${id}`;
  return doc
    ? { method: "PUT", path: `${path}/${doc.id}`, options: { body: { body: values }, headers: { "If-Match": `"${doc.revision}"` } } }
    : { method: "POST", path, options: { body: { kind: SETTINGS_KIND, name: SETTINGS_NAME, body: values } } };
}

/** The path that saves the API key `key` of a package. */
export const keyPath = (packageId, key) => `${secretsPath(packageId)}/${encodeURIComponent(key)}`;

export function createExtensionsApi(client) {
  /** Calls `method path` with `tokens`, `{project, extension}`. Takes the client's own options. */
  const call = (link, tokens, method, path, { headers, ...options } = {}) => link.request(method, path, { ...options, headers: { ...headers, ...headersOf(tokens) } });

  // The names of the API keys saved for `item` on the instance machine, never
  // their values. Null when they couldn't be read, which fails nothing else.
  async function savedKeys(link, tokens, item) {
    if (!item.manifest?.secrets?.length) return [];
    try {
      return ((await call(link, tokens, "GET", secretsPath(item.package_id))).items ?? []).map(({ key }) => key);
    } catch (err) {
      if (isSuperseded(err)) throw err;
      console.error("Reading an extension's saved keys failed:", err);
      return null;
    }
  }

  return {
    /** The client bound to its connection now; every other call takes it first. */
    bind: () => client.bind(),
    call,
    /** The project the service has open: `{path, token}`. */
    async project(link) {
      const status = await link.get("/service/status");
      return { path: status.project ?? "", token: status.project_token ?? "" };
    },
    list: async (link, tokens) => ((await call(link, tokens, "GET", "/extensions")).items ?? []).map(toExtension),
    savedKeys,
    async details(link, tokens, id) {
      const item = await call(link, tokens, "GET", `/extensions/${id}`);
      return { ...toExtension(item), ...toDetails(item), savedKeys: await savedKeys(link, tokens, item) };
    },
    /** The Document that holds `id`'s settings, `{id, revision}`, or null with none saved. */
    async settingsDocument(link, tokens, id) {
      const page = await call(link, tokens, "GET", `/documents/extension/${id}`, { query: { kind: SETTINGS_KIND, limit: 1 } });
      return toDocument(page.items?.[0]);
    },
    logs: async (link, tokens, id) => ((await call(link, tokens, "GET", `/extensions/${id}/logs`)).items ?? []).map(toLine),
    /**
     * What `id` keeps in the project: `{documents, bytes, settings}`.
     * `settings` is whether any were saved; their Document isn't counted.
     */
    async saved(link, tokens, id) {
      const saved = { documents: 0, bytes: 0, settings: false };
      let cursor;
      do {
        const page = await call(link, tokens, "GET", `/documents/extension/${id}`, { query: { limit: DOCUMENT_PAGE, cursor } });
        for (const doc of page.items ?? []) {
          if (doc.kind === SETTINGS_KIND) saved.settings = true;
          else {
            saved.documents++;
            saved.bytes += doc.body_size ?? 0;
          }
        }
        cursor = page.next_cursor ?? undefined;
      } while (cursor);
      return saved;
    },
  };
}
