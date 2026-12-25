import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SRC = fileURLToPath(new URL("..", import.meta.url));
// Generated Wails bindings.
const SKIP = new Set(["bindings"]);

/** Walks `dir` and returns non-test source files matching `extensions`. */
export function sourceFiles(extensions, dir = SRC) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : sourceFiles(extensions, path);
    return extensions.some((ext) => entry.name.endsWith(ext)) && !entry.name.endsWith(".test.js") ? [path] : [];
  });
}

/** 1-based line number for `index` in `text`. */
export const lineOf = (text, index) => text.slice(0, index).split("\n").length;
