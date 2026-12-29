import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dirtyPathsOf,
  fileLanguage,
  isBinaryFileEntry,
  isImageMime,
  isProtectedFile,
  isReadOnlyFile,
  looksLikeMinifiedHtml,
  sameFileEntry,
  serializeFilesForSave,
  sortRigFilePaths,
  validateRigFilePath,
} from "./rigFiles.js";

test("isBinaryFileEntry identifies base64 asset objects vs UTF-8 text files", () => {
  assert.equal(isBinaryFileEntry("return {}"), false);
  assert.equal(isBinaryFileEntry(null), false);
  assert.equal(
    isBinaryFileEntry({ encoding: "base64", mime_type: "image/png", size_bytes: 4, content: "AAAA" }),
    true,
  );
});

test("isProtectedFile and isReadOnlyFile protect manifest.json and index.json", () => {
  assert.equal(isProtectedFile("manifest.json"), true);
  assert.equal(isProtectedFile("hooks.lua"), false);
  assert.equal(isReadOnlyFile("index.json"), true);
  assert.equal(isReadOnlyFile("manifest.json"), false);
  assert.equal(isReadOnlyFile("custom.lock", ["index.json", "custom.lock"]), true);
});

test("validateRigFilePath enforces Marasi package path rules", () => {
  assert.deepEqual(validateRigFilePath("hooks.lua"), { ok: true, path: "hooks.lua" });
  assert.deepEqual(validateRigFilePath("routes.lua"), { ok: true, path: "routes.lua" });
  assert.deepEqual(validateRigFilePath("lib/util.lua"), { ok: true, path: "lib/util.lua" });
  assert.deepEqual(validateRigFilePath("lib/nested/helper.lua"), { ok: true, path: "lib/nested/helper.lua" });
  assert.deepEqual(validateRigFilePath("assets/web/index.html"), { ok: true, path: "assets/web/index.html" });
  assert.deepEqual(validateRigFilePath("assets/logo.png"), { ok: true, path: "assets/logo.png" });

  // Disallowed paths
  assert.equal(validateRigFilePath("").ok, false);
  assert.equal(validateRigFilePath("manifest.json").ok, false);
  assert.equal(validateRigFilePath("index.json").ok, false);
  assert.equal(validateRigFilePath("foo.lua").ok, false);
  assert.equal(validateRigFilePath("lib/readme.txt").ok, false);
  assert.equal(validateRigFilePath("lib/.lua").ok, false);
  assert.equal(validateRigFilePath("assets/../evil.lua").ok, false);
  assert.equal(validateRigFilePath("/assets/a.html").ok, false);
  assert.equal(validateRigFilePath("assets\\a.html").ok, false);
  assert.equal(validateRigFilePath("assets/").ok, false);
});

test("sortRigFilePaths puts manifest, hooks, routes, lib, assets, and index.json in deterministic order", () => {
  const sorted = sortRigFilePaths([
    "index.json",
    "assets/z.css",
    "lib/b.lua",
    "routes.lua",
    "assets/a.html",
    "manifest.json",
    "lib/a.lua",
    "hooks.lua",
  ]);
  assert.deepEqual(sorted, [
    "manifest.json",
    "hooks.lua",
    "routes.lua",
    "lib/a.lua",
    "lib/b.lua",
    "assets/a.html",
    "assets/z.css",
    "index.json",
  ]);
});

test("fileLanguage maps rig paths to CodeMirror language, autocomplete kind/VM, and Prettify format", () => {
  assert.deepEqual(fileLanguage("hooks.lua"), { lang: "lua", acKind: "lua", vm: "hooks", prettifyFormat: "lua" });
  assert.deepEqual(fileLanguage("routes.lua"), { lang: "lua", acKind: "lua", vm: "routes", prettifyFormat: "lua" });
  assert.deepEqual(fileLanguage("lib/helpers.lua"), { lang: "lua", acKind: "lua", vm: "all", prettifyFormat: "lua" });
  assert.deepEqual(fileLanguage("manifest.json"), { lang: "json", acKind: "manifest", vm: "all", prettifyFormat: "json" });
  assert.deepEqual(fileLanguage("index.json"), { lang: "json", acKind: null, vm: "all", prettifyFormat: "json" });
  assert.deepEqual(fileLanguage("assets/web/index.html"), { lang: "html", acKind: "html", vm: "all", prettifyFormat: "html" });
  assert.deepEqual(fileLanguage("assets/web/app.css"), { lang: "css", acKind: "css", vm: "all", prettifyFormat: "css" });
  assert.deepEqual(fileLanguage("assets/web/app.js"), { lang: "js", acKind: "js", vm: "all", prettifyFormat: "js" });
  assert.deepEqual(fileLanguage("assets/notes.txt"), { lang: "text", acKind: null, vm: "all", prettifyFormat: null });
});

test("looksLikeMinifiedHtml flags bundled/minified HTML and leaves hand-authored HTML editable", () => {
  const handAuthored = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Demo</title>
</head>
<body>
  <div class="m-page">
    <div class="m-toolbar"><h1>Demo</h1></div>
  </div>
</body>
</html>`;
  assert.equal(looksLikeMinifiedHtml("assets/web/index.html", handAuthored), false);
  assert.equal(looksLikeMinifiedHtml("hooks.lua", "a".repeat(2000)), false);

  // Single-file Vite bundle with long minified script line
  const bundled = `<!doctype html><html><head><script type="module" crossorigin>${"var x=1;".repeat(120)}</script></head><body><div id="app"></div></body></html>`;
  assert.equal(looksLikeMinifiedHtml("assets/web/index.html", bundled), true);

  // Minified HTML with very low newline density
  const minified = `<!doctype html><html><body>${"<span>item</span>".repeat(80)}</body></html>`;
  assert.equal(looksLikeMinifiedHtml("assets/index.htm", minified), true);
});

test("serializeFilesForSave omits index.json and preserves binary assets verbatim", () => {
  const bin = { encoding: "base64", mime_type: "image/png", size_bytes: 3, content: "AQID" };
  const payload = serializeFilesForSave({
    "manifest.json": '{"id":"local/demo"}',
    "index.json": '{"hooks":[]}',
    "hooks.lua": "return {}",
    "assets/icon.png": bin,
  });

  assert.equal(payload["index.json"], undefined);
  assert.equal(payload["manifest.json"], '{"id":"local/demo"}');
  assert.equal(payload["hooks.lua"], "return {}");
  assert.deepEqual(payload["assets/icon.png"], bin);
});

test("dirtyPathsOf and sameFileEntry detect edits, additions, deletions, and ignore index.json", () => {
  const base = {
    "manifest.json": '{"id":"local/a"}',
    "index.json": '{"hooks":[]}',
    "hooks.lua": "return {}",
    "assets/icon.png": { encoding: "base64", mime_type: "image/png", size_bytes: 2, content: "AQI=" },
  };
  const same = {
    ...base,
    "index.json": '{"hooks":["request"]}',
  };
  assert.equal(sameFileEntry(base["assets/icon.png"], { ...base["assets/icon.png"] }), true);
  assert.deepEqual([...dirtyPathsOf(base, same)], []);

  const changed = {
    "manifest.json": '{"id":"local/a"}',
    "hooks.lua": "return { request = function() end }",
    "lib/util.lua": "return {}",
  };
  assert.deepEqual([...dirtyPathsOf(base, changed)].sort(), [
    "assets/icon.png",
    "hooks.lua",
    "lib/util.lua",
  ]);
});

test("isImageMime identifies previewable image MIME types", () => {
  assert.equal(isImageMime("image/png"), true);
  assert.equal(isImageMime("image/webp"), true);
  assert.equal(isImageMime("application/octet-stream", "assets/logo.png"), true);
  assert.equal(isImageMime("application/wasm", "assets/mod.wasm"), false);
});
