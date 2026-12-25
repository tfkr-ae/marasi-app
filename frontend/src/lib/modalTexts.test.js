import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { lineOf, sourceFiles, SRC } from "./testSourceFiles.js";

// Every Skeleton built-in modal (`confirm`, `prompt`, `alert`) goes through
// lib/modals.js so its `title` and `body` are escaped before Skeleton draws
// them with `{@html}`.

const ALLOWED = new Set(["lib/modals.js"]);
const EXTENSIONS = [".svelte", ".js"];

function modalOffences(text) {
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
  for (const file of sourceFiles(EXTENSIONS)) {
    const name = relative(SRC, file);
    if (ALLOWED.has(name)) continue;
    const text = readFileSync(file, "utf8");
    for (const line of modalOffences(text)) offenders.push(`${name}:${line}`);
  }
  assert.deepEqual(offenders, [], `Build these modals with lib/modals.js:\n${offenders.join("\n")}`);
});
