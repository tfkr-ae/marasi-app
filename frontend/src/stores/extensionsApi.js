// The Extensions page's api over the service client: the open project and its
// Project token, the /extensions routes with the tokens a call carries, and
// an extension's Documents, mapped to the shape createExtensionsStore keeps.

/** The Document kind that holds an extension's settings, which Marasi reads. */
export const SETTINGS_KIND = "marasi.settings";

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

function headersOf({ project = "", extension = "" } = {}) {
  return {
    ...(project ? { "X-Marasi-Project-Token": project } : {}),
    ...(extension ? { "X-Marasi-Extension-Token": extension } : {}),
  };
}

export function createExtensionsApi(client) {
  /** Calls `method path` with `tokens`, `{project, extension}`. Takes the client's own options. */
  const call = (link, tokens, method, path, options = {}) => link.request(method, path, { ...options, headers: headersOf(tokens) });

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
    async details(link, tokens, id) {
      const item = await call(link, tokens, "GET", `/extensions/${id}`);
      return { ...toExtension(item), ...toDetails(item) };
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
