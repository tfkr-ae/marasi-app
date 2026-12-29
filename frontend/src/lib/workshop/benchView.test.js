import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clampWorkshopSplit,
  filterSnippets,
  formatRunResult,
  isSnippetAttached,
  isSnippetPending,
} from "./benchView.js";

const SNIPPETS = [
  { id: "1", scope: "project", name: "Find GraphQL", kind: "script", code: "marasi:traffic()" },
  { id: "2", scope: "project", name: "Strip JWT", kind: "hook", code: "processRequest" },
  { id: "3", scope: "library", name: "Dump Cookies", kind: "script", code: "marasi:traffic()" },
];

test("filterSnippets narrows by kind and case-insensitive name/code search", () => {
  assert.deepEqual(filterSnippets(SNIPPETS, { search: "", kind: "all" }).map((s) => s.id), ["1", "2", "3"]);
  assert.deepEqual(filterSnippets(SNIPPETS, { search: "", kind: "script" }).map((s) => s.id), ["1", "3"]);
  assert.deepEqual(filterSnippets(SNIPPETS, { search: "", kind: "hook" }).map((s) => s.id), ["2"]);
  assert.deepEqual(filterSnippets(SNIPPETS, { search: "jwt", kind: "all" }).map((s) => s.id), ["2"]);
  assert.deepEqual(filterSnippets(SNIPPETS, { search: "cookies", kind: "script" }).map((s) => s.id), ["3"]);
  assert.deepEqual(filterSnippets(SNIPPETS, { search: "cookies", kind: "hook" }), []);
});

test("formatRunResult formats JSON values cleanly and distinguishes nil/empty results", () => {
  assert.equal(formatRunResult({ count: 3, items: ["a"] }), '{\n  "count": 3,\n  "items": [\n    "a"\n  ]\n}');
  assert.equal(formatRunResult("hello"), '"hello"');
  assert.equal(formatRunResult(null), "");
  assert.equal(formatRunResult(undefined), "");
});

test("isSnippetAttached and isSnippetPending match by snippetId and scope", () => {
  const attachedHook = { status: "attached", snippetId: "2", scope: "project" };
  assert.equal(isSnippetAttached(SNIPPETS[1], attachedHook), true);
  assert.equal(isSnippetAttached(SNIPPETS[0], attachedHook), false);
  assert.equal(isSnippetAttached({ id: "2", scope: "library" }, attachedHook), false);

  const pendingHook = { status: "untrusted_pending", snippetId: "2", scope: "project" };
  assert.equal(isSnippetAttached(SNIPPETS[1], pendingHook), false);
  assert.equal(isSnippetPending(SNIPPETS[1], pendingHook), true);
  assert.equal(isSnippetPending(SNIPPETS[0], pendingHook), false);
});

test("clampWorkshopSplit bounds editor share between 25% and 78%", () => {
  assert.equal(clampWorkshopSplit(0.1), 0.25);
  assert.equal(clampWorkshopSplit(0.56), 0.56);
  assert.equal(clampWorkshopSplit(0.95), 0.78);
});
