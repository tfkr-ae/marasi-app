// The Extensions page's api over the service client: the open project and its
// Project token, every /extensions and library route with the tokens a call
// carries, and an extension's Documents, mapped to the shape
// createExtensionsStore and createExtensionLibrary keep.

import { readable } from "svelte/store";
import { isSuperseded } from "../lib/service/errors.js";

/** The Document kind that holds a rig's settings, which Marasi reads. */
export const SETTINGS_KIND = "marasi.settings";
const SETTINGS_NAME = "Rig settings";

const DOCUMENT_PAGE = 500;
const LIBRARY = "/rigs/library";
const PACKAGE_FILE = "application/zip";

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
    enabled: item.enabled === true,
    digest: item.digest ?? "",
    token: item.rig_token ?? "",
    permissions: item.permissions ?? [],
    replacedPermissions: item.replaced_permissions ?? null,
    error: item.error_message ?? "",
    differsFromLibrary: item.differs_from_library === true,
    libraryVersion: item.library_version ?? "",
    /** Whether `extension push --watch` put this version here. It can change with the same digest. */
    development: item.development === true,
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

/** What only GET /extensions/{id} and a write's answer hold: `manifest`, `index`, the current value of each setting and `settingsToken`. */
export function toDetails(item) {
  return {
    manifest: item.manifest ?? null,
    index: item.index ?? null,
    settings: item.settings ?? {},
    settingsToken: item.settings_token ?? "",
  };
}

/** A log line, from GET /extensions/{id}/logs or extension.log. */
export const toLine = ({ time, level, source, text }) => ({ time, level, source, text });

/** A library package's global settings: effective values, explicit overrides and precondition token. */
export function toLibrarySettings(item) {
  return {
    packageId: item?.package_id ?? "",
    settings: item?.settings ?? {},
    overrides: item?.overrides ?? {},
    settingsToken: item?.settings_token ?? "none",
    updatedAt: item?.updated_at ?? "",
  };
}

const secretsPath = (packageId) => `${LIBRARY}/${packageId}/secrets`;
const librarySettingsPath = (packageId) => `${LIBRARY}/${packageId}/settings`;
const documentsPath = (id) => `/documents/rig/${id}`;

/** The headers that carry `{project, extension}`, the tokens of a call. */
export function headersOf({ project = "", extension = "" } = {}) {
  return {
    ...(project ? { "X-Marasi-Project-Token": project } : {}),
    ...(extension ? { "X-Marasi-Rig-Token": extension } : {}),
  };
}

/** A Document's `{id, revision}`, or null for none. */
const toDocument = (doc) => (doc ? { id: doc.id, revision: doc.revision } : null);

/** `instance` is a store of the service instance `client` reaches (activeConnection.js's activeInstance). */
export function createExtensionsApi(client, instance = readable({ where: "", returning: false })) {
  /** Calls `method path` with `tokens`, `{project, extension}`. Takes the client's own options. */
  const call = (link, tokens, method, path, { headers, ...options } = {}) => link.request(method, path, { ...options, headers: { ...headers, ...headersOf(tokens) } });

  // A write the service answers with the installation, as `{extension, details}`.
  async function change(...request) {
    const item = await call(...request);
    return { extension: toExtension(item), details: toDetails(item) };
  }

  // The names of the API keys saved for a package on the instance machine, never
  // their values. Null when they couldn't be read, which fails nothing else.
  async function savedKeys(link, tokens, { packageId, manifest }) {
    if (!manifest?.secrets?.length) return [];
    try {
      return ((await call(link, tokens, "GET", secretsPath(packageId))).items ?? []).map(({ key }) => key);
    } catch (err) {
      if (isSuperseded(err)) throw err;
      console.error("Reading an extension's saved keys failed:", err);
      return null;
    }
  }

  return {
    /** The client bound to its connection now; every other call takes it first. */
    bind: () => client.bind(),
    instance,
    /** The project the service has open: `{path, token}`. */
    async project(link) {
      const status = await link.get("/service/status");
      return { path: status.project ?? "", token: status.project_token ?? "" };
    },
    /** The service's live Rig authoring contract (`GET /rigs/contract`). */
    contract: (link) => link.get("/rigs/contract"),
    list: async (link, tokens) => ((await call(link, tokens, "GET", "/rigs")).items ?? []).map(toExtension),
    async get(link, tokens, id) {
      const item = await call(link, tokens, "GET", `/rigs/${id}`);
      return { extension: toExtension(item), details: toDetails(item) };
    },
    savedKeys,
    async details(link, tokens, id) {
      const item = await call(link, tokens, "GET", `/rigs/${id}`);
      const extension = { ...toExtension(item), ...toDetails(item) };
      return { ...extension, savedKeys: await savedKeys(link, tokens, extension) };
    },
    /** Installs `{bytes}`, a package file's, `{packageId}`, the library's, or `{files}`, JSON authoring files (extensionsStore.install). */
    install(link, tokens, { bytes, packageId, files }, { reattachFrom, replace, approve, awaitApproval } = {}) {
      const options = {
        ...(reattachFrom ? { reattach_from: reattachFrom } : {}),
        ...(replace ? { replace } : {}),
        ...(approve ? { approve: true } : {}),
        ...(awaitApproval ? { await_approval: true } : {}),
      };
      if (files) return change(link, tokens, "POST", "/rigs", { body: { files, ...options } });
      return change(link, tokens, "POST", "/rigs", packageId ? { body: { package_id: packageId, ...options } } : { query: options, raw: bytes, contentType: PACKAGE_FILE });
    },
    /** Approves the package `digest` of `id`, saving `settings` and checking `settingsToken` when given. */
    approve: (link, tokens, id, digest, { settings, settingsToken } = {}) =>
      change(link, tokens, "POST", `/rigs/${id}/approve`, {
        body: {
          digest,
          ...(settings ? { settings } : {}),
          ...(settingsToken ? { settings_token: settingsToken } : {}),
        },
      }),
    enable: (link, tokens, id, enabled) => change(link, tokens, "POST", `/rigs/${id}/enable`, { body: { enabled } }),
    /** Uninstalls `id`, or deletes what a removed one left. Resolves to the rig. */
    uninstall: async (link, tokens, id, { deleteData }) => toExtension(await call(link, tokens, "DELETE", `/rigs/${id}`, deleteData ? { query: { delete_data: true } } : {})),
    /** Calls `id`'s Rig route `name` with `input`, which JSON can hold. */
    callRoute: (link, tokens, id, name, input) => call(link, tokens, "POST", `/rigs/${id}/fn/${encodeURIComponent(name)}`, { body: input }),
    /** One of `id`'s own files, `path` as the manifest names it, as text. Marasi serves them while it is enabled. */
    async asset(link, tokens, id, path) {
      const bytes = await call(link, tokens, "GET", `/rigs/${id}/${path.split("/").map(encodeURIComponent).join("/")}`, { as: "bytes" });
      return new TextDecoder().decode(bytes);
    },
    /** All source files of `id` (`GET /rigs/{id}/files`), available across all installed statuses without starting a Lua VM. */
    async files(link, tokens, id) {
      const res = await call(link, tokens, "GET", `/rigs/${id}/files`);
      return {
        id: res.id ?? id,
        packageId: res.package_id ?? "",
        status: res.status ?? "disabled",
        digest: res.digest ?? "",
        token: res.rig_token ?? "",
        files: res.files ?? {},
        readonlyFiles: Array.isArray(res.readonly_files) ? res.readonly_files : ["index.json"],
      };
    },
    /** Downloads the `.marasi-rig` zip bytes of `id` (`GET /rigs/{id}/archive`). */
    archive: (link, tokens, id) => call(link, tokens, "GET", `/rigs/${id}/archive`, { as: "bytes" }),
    /** Saves the API key `key` of a package on the instance machine. */
    saveKey: (link, tokens, packageId, key, value) => call(link, tokens, "PUT", `${secretsPath(packageId)}/${encodeURIComponent(key)}`, { body: { value } }),
    /**
     * Makes `values` the saved settings of `id`: over `doc` (settingsDocument)
     * while it is still at that revision, or a first one. Resolves to the new `doc`.
     */
    async saveSettings(link, tokens, id, doc, values) {
      const saved = doc
        ? await call(link, tokens, "PUT", `${documentsPath(id)}/${doc.id}`, { body: { body: values }, headers: { "If-Match": `"${doc.revision}"` } })
        : await call(link, tokens, "POST", documentsPath(id), { body: { kind: SETTINGS_KIND, name: SETTINGS_NAME, body: values } });
      return toDocument(saved);
    },
    /** The Document that holds `id`'s settings, `{id, revision}`, or null with none saved. */
    async settingsDocument(link, tokens, id) {
      const page = await call(link, tokens, "GET", documentsPath(id), { query: { kind: SETTINGS_KIND, limit: 1 } });
      return toDocument(page.items?.[0]);
    },
    /** The settings saved with `id`, `{}` for none. */
    async savedSettings(link, tokens, id) {
      const { items } = await call(link, tokens, "GET", documentsPath(id), { query: { kind: SETTINGS_KIND, limit: 1 } });
      const doc = items?.find((d) => d.kind === SETTINGS_KIND);
      return doc ? (await call(link, tokens, "GET", `${documentsPath(id)}/${doc.id}`)).body : {};
    },
    logs: async (link, tokens, id) => ((await call(link, tokens, "GET", `/rigs/${id}/logs`)).items ?? []).map(toLine),
    /**
     * What `id` keeps in the project: `{documents, bytes, settings}`.
     * `settings` is whether any were saved; their Document isn't counted.
     */
    async saved(link, tokens, id) {
      const saved = { documents: 0, bytes: 0, settings: false };
      let cursor;
      do {
        const page = await call(link, tokens, "GET", documentsPath(id), { query: { limit: DOCUMENT_PAGE, cursor } });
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

    /** The library's packages. */
    packages: async (link, tokens) => ((await call(link, tokens, "GET", LIBRARY)).items ?? []).map(toPackage),
    /** One library package by package ID, or null when it is not in the library. */
    async package(link, tokens, packageId) {
      try {
        return toPackage(await call(link, tokens, "GET", `${LIBRARY}/${packageId}`));
      } catch (err) {
        if (err?.status === 404) return null;
        throw err;
      }
    },
    /** Saves a package in the library: `{bytes}`, a file's, or that of the installed extension `{id}`. */
    addPackage: async (link, tokens, { bytes, id }) => toPackage(await call(link, tokens, "POST", LIBRARY, bytes ? { raw: bytes, contentType: PACKAGE_FILE } : { body: { installation_id: id } })),
    removePackage: (link, tokens, packageId) => call(link, tokens, "DELETE", `${LIBRARY}/${packageId}`),
    setAutoInclude: async (link, tokens, packageId, on) => {
      const item = await call(link, tokens, "POST", `${LIBRARY}/${packageId}/auto-include`, { body: { auto_include: on } });
      return item?.package_id ? toPackage(item) : null;
    },
    /** Global settings of a library package (`GET /rigs/library/{author}/{slug}/settings`). */
    librarySettings: async (link, tokens, packageId) => toLibrarySettings(await call(link, tokens, "GET", librarySettingsPath(packageId))),
    /** Replaces the saved global setting overrides of a library package with `If-Match`. */
    saveLibrarySettings: async (link, tokens, packageId, overrides, settingsToken) =>
      toLibrarySettings(
        await call(link, tokens, "PUT", librarySettingsPath(packageId), {
          body: { settings: overrides },
          headers: { "If-Match": settingsToken },
        }),
      ),
    /** Resets all saved global setting overrides of a library package with `If-Match`. */
    resetLibrarySettings: async (link, tokens, packageId, settingsToken) =>
      toLibrarySettings(
        await call(link, tokens, "DELETE", librarySettingsPath(packageId), {
          headers: { "If-Match": settingsToken },
        }),
      ),
    /** Resets one saved global setting override of a library package with `If-Match`. */
    resetLibrarySettingKey: async (link, tokens, packageId, key, settingsToken) =>
      toLibrarySettings(
        await call(link, tokens, "DELETE", `${librarySettingsPath(packageId)}/${encodeURIComponent(key)}`, {
          headers: { "If-Match": settingsToken },
        }),
      ),
    /** The package in a file's bytes, neither installed nor saved. Null for one Marasi can't read. */
    async packageOf(link, tokens, bytes) {
      const { digest, manifest, index } = await call(link, tokens, "POST", "/rigs/validate", { raw: bytes, contentType: PACKAGE_FILE });
      return digest && manifest ? toPackage({ package_id: manifest.id, version: manifest.version, digest, manifest, index }) : null;
    },
  };
}
