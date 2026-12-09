import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Every Skeleton built-in modal (`confirm`, `prompt`, `alert`) goes through
// lib/modals.js so its `title` and `body` are escaped before Skeleton draws
// them with `{@html}`.

const SRC = fileURLToPath(new URL("..", import.meta.url));
const SKIP = new Set(["bindings"]);
const ALLOWED = new Set(["lib/modals.js"]);
const EXTENSIONS = [".svelte", ".js"];

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : sourceFiles(path);
    return EXTENSIONS.some((ext) => entry.name.endsWith(ext)) && !entry.name.endsWith(".test.js") ? [path] : [];
  });
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;

export function modalOffences(text) {
  const offences = [];
  for (const match of text.matchAll(/\btype\s*:\s*["'`](confirm|prompt|alert)["'`]/g)) {
    offences.push(lineOf(text, match.index));
  }
  return offences;
}

test("a built-in modal built outside lib/modals.js is caught", () => {
  assert.deepEqual(modalOffences('modalStore.trigger({ type: "confirm", title: "Delete?" });'), [1]);
  assert.deepEqual(modalOffences("const m = {\n  type: 'prompt',\n  title: 'Rename',\n};"), [2]);
  assert.deepEqual(modalOffences('modalStore.trigger({ type: "alert", body: "Hi" });'), [1]);
  assert.deepEqual(modalOffences('modalStore.trigger({ type: "component", component: "Project" });'), []);
  assert.deepEqual(modalOffences('modalStore.trigger(confirmModal({ title: "Delete?" }));'), []);
});

test("every built-in modal goes through lib/modals.js", () => {
  const offenders = [];
  for (const file of sourceFiles(SRC)) {
    const name = relative(SRC, file);
    if (ALLOWED.has(name)) continue;
    const text = readFileSync(file, "utf8");
    for (const line of modalOffences(text)) offenders.push(`${name}:${line}`);
  }
  assert.deepEqual(offenders, [], `Build these modals with lib/modals.js:\n${offenders.join("\n")}`);
});
