import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Every toast is one of lib/toasts.js's kinds, which alone set its colour and
// how long it shows. A toast built anywhere else (a `trigger({ message … })`
// or a `background: "variant-filled-…"`) picks its own; use toastDone,
// toastSuccess, toastWarning, toastError, toastJump, toastUndo, showToast or
// toastSettings instead.

const SRC = fileURLToPath(new URL("..", import.meta.url));
const SKIP = new Set(["bindings"]);
const ALLOWED = new Set(["lib/toasts.js"]);
const EXTENSIONS = [".svelte", ".js"];

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP.has(entry.name) ? [] : sourceFiles(path);
    return EXTENSIONS.some((ext) => entry.name.endsWith(ext)) && !entry.name.endsWith(".test.js") ? [path] : [];
  });
}

// The object literal opened at `start` (a "{"), up to its closing brace.
function objectAt(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;

export function toastOffences(text) {
  const offences = [];
  for (const match of text.matchAll(/\.trigger\(\s*\{/g)) {
    const object = objectAt(text, match.index + match[0].length - 1);
    if (/\bmessage\s*:|^\{\s*message\b/.test(object)) offences.push(lineOf(text, match.index));
  }
  for (const match of text.matchAll(/\bbackground\s*:\s*["'`]variant-/g)) offences.push(lineOf(text, match.index));
  return offences;
}

test("a toast built outside lib/toasts.js is caught", () => {
  assert.deepEqual(toastOffences('toastStore.trigger({ message: "Saved" });'), [1]);
  assert.deepEqual(toastOffences('const t = {\n  message: "x",\n  background: "variant-filled-success",\n};'), [3]);
  assert.deepEqual(toastOffences('modalStore.trigger({ type: "confirm", title: "Delete?" });'), []);
  assert.deepEqual(toastOffences("toastStore.trigger(toastSettings(\"neutral\", \"Saved\"));"), []);
});

test("every toast goes through lib/toasts.js", () => {
  const offenders = [];
  for (const file of sourceFiles(SRC)) {
    const name = relative(SRC, file);
    if (ALLOWED.has(name)) continue;
    const text = readFileSync(file, "utf8");
    for (const line of toastOffences(text)) offenders.push(`${name}:${line}`);
  }
  assert.deepEqual(offenders, [], `Build these toasts with lib/toasts.js:\n${offenders.join("\n")}`);
});
