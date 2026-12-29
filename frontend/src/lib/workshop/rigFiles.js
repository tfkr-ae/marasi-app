// Pure helpers for Workshop Rigs multi-file authoring:
// package path validation (matching Marasi's ValidateExtensionPackagePath),
// deterministic file tree ordering, CodeMirror/autocomplete/Prettify language
// mapping, bundled/minified HTML detection, binary asset handling, and dirty diffing.

const TOP_ORDER = {
  "manifest.json": 0,
  "hooks.lua": 1,
  "routes.lua": 2,
};

const IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "image/avif",
  "image/bmp",
]);

const IMAGE_EXT = /\.(?:png|jpe?g|gif|webp|svg|ico|avif|bmp)$/i;
const HTML_EXT = /\.html?$/i;

/** Whether a file entry from `GET /rigs/{id}/files` is a base64 binary asset object. */
export function isBinaryFileEntry(entry) {
  return Boolean(entry && typeof entry === "object" && entry.encoding === "base64");
}

/** Whether `path` is protected (editable, but cannot be deleted or renamed). */
export function isProtectedFile(path) {
  return path === "manifest.json";
}

/** Whether `path` is auto-generated / read-only (`index.json` or listed in `readonlyFiles`). */
export function isReadOnlyFile(path, readonlyFiles = ["index.json"]) {
  return path === "index.json" || (Array.isArray(readonlyFiles) && readonlyFiles.includes(path));
}

/**
 * Validates a user-chosen path for creating or renaming a Rig package file,
 * matching Marasi's `ValidateExtensionPackagePath` rules.
 * Disallows `manifest.json` and `index.json` as create/rename targets.
 */
export function validateRigFilePath(raw) {
  const p = String(raw ?? "").trim();
  if (!p) return { ok: false, error: "Enter a file path" };
  if (p.includes("\0")) return { ok: false, error: "Path cannot contain NUL bytes" };
  if (p.includes("\\")) return { ok: false, error: "Use forward slashes (/) in paths" };
  if (p.startsWith("/") || p.endsWith("/")) {
    return { ok: false, error: "Use a relative path without leading or trailing slashes" };
  }
  const segments = p.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      return { ok: false, error: "Path cannot contain empty, '.', or '..' segments" };
    }
  }
  if (p === "manifest.json" || p === "index.json") {
    return { ok: false, error: `${p} is reserved` };
  }
  if (p === "hooks.lua" || p === "routes.lua") {
    return { ok: true, path: p };
  }
  const slash = p.indexOf("/");
  if (slash === -1) {
    return { ok: false, error: "Allowed paths: hooks.lua, routes.lua, lib/*.lua, or assets/*" };
  }
  const top = p.slice(0, slash);
  if (top === "lib") {
    const base = segments[segments.length - 1];
    if (!base.endsWith(".lua") || base.length <= 4) {
      return { ok: false, error: "Files under lib/ must end with .lua" };
    }
    return { ok: true, path: p };
  }
  if (top === "assets") {
    return { ok: true, path: p };
  }
  return { ok: false, error: "Allowed directories are lib/ and assets/" };
}

/** Deterministic package tree order: manifest, hooks, routes, lib/*, assets/*, index.json. */
export function sortRigFilePaths(paths) {
  const rank = (p) => {
    if (Object.hasOwn(TOP_ORDER, p)) return TOP_ORDER[p];
    if (p.startsWith("lib/")) return 3;
    if (p.startsWith("assets/")) return 4;
    if (p === "index.json") return 6;
    return 5;
  };
  return [...paths].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * Maps a Rig package path to its CodeMirror syntax mode, live autocomplete
 * source (`acKind`, `vm`), and Prettify formatter key (`prettifyFormat`).
 */
export function fileLanguage(path) {
  const p = String(path ?? "");
  const lower = p.toLowerCase();
  if (p === "manifest.json") return { lang: "json", acKind: "manifest", vm: "all", prettifyFormat: "json" };
  if (p === "index.json") return { lang: "json", acKind: null, vm: "all", prettifyFormat: "json" };
  if (p === "hooks.lua") return { lang: "lua", acKind: "lua", vm: "hooks", prettifyFormat: "lua" };
  if (p === "routes.lua") return { lang: "lua", acKind: "lua", vm: "routes", prettifyFormat: "lua" };
  if (lower.endsWith(".lua")) return { lang: "lua", acKind: "lua", vm: "all", prettifyFormat: "lua" };
  if (HTML_EXT.test(lower)) return { lang: "html", acKind: "html", vm: "all", prettifyFormat: "html" };
  if (lower.endsWith(".css")) return { lang: "css", acKind: "css", vm: "all", prettifyFormat: "css" };
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return { lang: "js", acKind: "js", vm: "all", prettifyFormat: "js" };
  }
  if (lower.endsWith(".json")) return { lang: "json", acKind: null, vm: "all", prettifyFormat: "json" };
  if (lower.endsWith(".xml") || lower.endsWith(".svg")) {
    return { lang: "xml", acKind: null, vm: "all", prettifyFormat: "xml" };
  }
  return { lang: "text", acKind: null, vm: "all", prettifyFormat: null };
}

/**
 * Detects bundled or minified HTML (such as a Vite single-file build) so the
 * editor opens it read-only behind an inline "Edit anyway" notice.
 */
export function looksLikeMinifiedHtml(path, content) {
  if (!HTML_EXT.test(String(path ?? "")) || typeof content !== "string") return false;
  const trimmed = content.trim();
  if (trimmed.length < 400) return false;

  const lines = trimmed.split(/\r?\n/);
  let maxLine = 0;
  for (const line of lines) {
    if (line.length > maxLine) maxLine = line.length;
  }

  // Long minified line (e.g. inline Vite JS/CSS bundle) or sparse newlines
  if (maxLine >= 500 && trimmed.length >= 600) return true;
  if (trimmed.length >= 1000 && lines.length <= 3) return true;
  if (trimmed.length >= 600 && trimmed.length / lines.length >= 220) return true;
  if (/type=["']module["'][^>]*\bcrossorigin\b/i.test(trimmed) && maxLine >= 300) return true;
  return false;
}

/** Whether a binary asset can be rendered inline as an image preview. */
export function isImageMime(mimeType = "", path = "") {
  const mime = String(mimeType ?? "").toLowerCase().split(";")[0].trim();
  if (IMAGE_MIMES.has(mime)) return true;
  return IMAGE_EXT.test(String(path ?? ""));
}

/** Returns a file entry comparison result (works for both strings and binary objects). */
function sameEntry(a, b) {
  if (a === b) return true;
  if (isBinaryFileEntry(a) && isBinaryFileEntry(b)) {
    return (
      a.content === b.content &&
      (a.mime_type ?? "") === (b.mime_type ?? "") &&
      (a.size_bytes ?? 0) === (b.size_bytes ?? 0)
    );
  }
  return false;
}

/** Returns a Set of paths that differ between `baseFiles` and `currentFiles` (ignoring read-only files). */
export function dirtyPathsOf(baseFiles = {}, currentFiles = {}, readonlyFiles = ["index.json"]) {
  const dirty = new Set();
  const keys = new Set([...Object.keys(baseFiles), ...Object.keys(currentFiles)]);
  for (const path of keys) {
    if (isReadOnlyFile(path, readonlyFiles)) continue;
    if (!Object.hasOwn(baseFiles, path) || !Object.hasOwn(currentFiles, path)) {
      dirty.add(path);
    } else if (!sameEntry(baseFiles[path], currentFiles[path])) {
      dirty.add(path);
    }
  }
  return dirty;
}

/** Whether two file maps have identical editable files (ignoring `index.json`). */
export function filesEqual(baseFiles, currentFiles, readonlyFiles = ["index.json"]) {
  return dirtyPathsOf(baseFiles, currentFiles, readonlyFiles).size === 0;
}

/**
 * Produces the JSON `files` payload for `POST /rigs` and `POST /rigs/validate`:
 * omits `index.json` / read-only files, keeps UTF-8 strings as strings, and
 * preserves binary assets verbatim as `{ encoding: "base64", mime_type, size_bytes, content }`.
 */
export function serializeFilesForSave(files = {}, readonlyFiles = ["index.json"]) {
  const out = {};
  for (const path of sortRigFilePaths(Object.keys(files))) {
    if (isReadOnlyFile(path, readonlyFiles)) continue;
    const entry = files[path];
    if (isBinaryFileEntry(entry)) {
      out[path] = {
        encoding: "base64",
        mime_type: entry.mime_type ?? "application/octet-stream",
        size_bytes: entry.size_bytes ?? 0,
        content: entry.content ?? "",
      };
    } else {
      out[path] = String(entry ?? "");
    }
  }
  return out;
}

/** Clones a file map deeply enough for independent base vs working buffers. */
export function cloneFiles(files = {}) {
  const out = {};
  for (const [path, entry] of Object.entries(files)) {
    out[path] = isBinaryFileEntry(entry) ? { ...entry } : String(entry ?? "");
  }
  return out;
}

/** Default starter content when creating a brand-new empty file in a Rig package. */
export function defaultContentForNewFile(path) {
  if (path === "hooks.lua") {
    return [
      "return {",
      "  request = function(req)",
      "    -- Inspect or annotate in-scope requests here",
      "  end,",
      "}",
      "",
    ].join("\n");
  }
  if (path === "routes.lua") {
    return [
      "return {",
      "  ping = {",
      '    description = "Health check",',
      "    readonly = true,",
      "    handler = function(input)",
      "      return { ok = true }",
      "    end,",
      "  },",
      "}",
      "",
    ].join("\n");
  }
  if (path.endsWith(".lua")) {
    return ["local M = {}", "", "return M", ""].join("\n");
  }
  if (HTML_EXT.test(path)) {
    return [
      "<!doctype html>",
      "<html>",
      "<head>",
      '  <meta charset="utf-8" />',
      "</head>",
      "<body>",
      '  <div class="m-page">',
      '    <div class="m-pane-body m-pad">',
      "      <p>Hello from Marasi Rig</p>",
      "    </div>",
      "  </div>",
      "</body>",
      "</html>",
      "",
    ].join("\n");
  }
  if (path.endsWith(".json")) return "{}\n";
  return "";
}
