import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { hiddenHeaders } from "../hiddenHeaders.js";
import { compileHeaderMatcher } from "../hiddenHeadersRules.js";
import {
  editorMenuFor,
  headerAtContext,
  isContextPress,
  resolveContextSelection,
  selectionAt,
  selectionHeader,
} from "./editorMenu.js";

const recipes = { items: [{ id: "recipe-1", name: "Recipe 1" }, { id: "recipe-2", name: "JWT" }], openId: "recipe-2" };

test("the menu offers Copy and Send to CyberChef's New recipe and recipes, the open one with ⌘⌥C's action", () => {
  const items = editorMenuFor({ recipes });
  assert.deepEqual(items.map((item) => item.id), ["copy", "chef"]);
  const chef = items[1];
  assert.deepEqual(
    chef.sub.map((item) => (item === "sep" ? "sep" : item.label)),
    ["New recipe", "sep", "Recipe 1", "JWT"],
  );
  assert.deepEqual(chef.action, { type: "send-to-chef", target: "new" });
  assert.deepEqual(chef.sub[0].action, { type: "send-to-chef", target: "new" });
  assert.deepEqual(chef.sub[3].action, { type: "send-to-chef", target: "recipe-2" });
  assert.equal(chef.sub[3].actionId, "global.send-to-cyberchef");
  assert.equal(chef.sub[2].actionId, undefined);
});

test("without CyberChef the menu is Copy alone", () => {
  assert.deepEqual(editorMenuFor({ recipes, chef: false }).map((item) => item.id), ["copy"]);
});

test("the header gives the selection's size and first line", () => {
  assert.deepEqual(selectionHeader("eyJhbGciOi"), { size: "10 characters", preview: "eyJhbGciOi" });
  assert.deepEqual(selectionHeader("a\nbc\n"), { size: "5 characters · 3 lines", preview: "a" });
  assert.equal(selectionHeader("x").size, "1 character");
});

// A stand-in for an editor element and its EditorView.
function editor({ query = false, from = 0, to = 0, doc = "" } = {}) {
  const el = {
    closest: (selector) => (selector === ".cm-editor" ? el : selector === ".ledger-query" && query ? {} : null),
    contains: () => true,
  };
  const view = { state: { selection: { main: { from, to, empty: from === to } }, sliceDoc: (a, b) => doc.slice(a, b) } };
  return { el, view, findView: () => view };
}

test("a right-click takes the editor's selection, never the query editor's, and nothing without one", () => {
  const { el, view, findView } = editor({ from: 4, to: 9, doc: "GET /login HTTP/1.1" });
  assert.deepEqual(selectionAt(el, findView), { editor: el, view, text: "/logi" });
  const query = editor({ query: true, from: 0, to: 3, doc: "host" });
  assert.equal(selectionAt(query.el, query.findView), null);
  const empty = editor({ doc: "abc" });
  assert.equal(selectionAt(empty.el, empty.findView), null);
  assert.equal(selectionAt({ closest: () => null }, () => null), null);
});

test("an editor that leaves its selection to the page gives the page's", () => {
  const { el, findView } = editor({ doc: "abc" });
  const domSelection = { isCollapsed: false, anchorNode: {}, toString: () => "bc" };
  assert.equal(selectionAt(el, findView, domSelection).text, "bc");
});

test("editorMenuFor offers Hide <header> with or without a selection", () => {
  const header = { name: "X-Trace-Id", lowerName: "x-trace-id" };
  const both = editorMenuFor({ recipes, header, hasSelection: true });
  assert.deepEqual(
    both.map((item) => (item === "sep" ? "sep" : item.id)),
    ["copy", "chef", "sep", "hide-header"],
  );
  assert.deepEqual(both[3].action, { type: "hide-header", name: "x-trace-id", displayName: "X-Trace-Id" });

  const headerOnly = editorMenuFor({ recipes, header, hasSelection: false });
  assert.deepEqual(headerOnly.map((item) => item.id), ["hide-header"]);
  assert.equal(headerOnly[0].label, "Hide X-Trace-Id");
});

test("headerAtContext detects a header line in HTTP editors and ignores start lines and bodies", () => {
  const doc = "GET /api HTTP/1.1\nHost: example.com\nX-Trace-Id: abc\n\nX-Body-Key: 123";
  const state = EditorState.create({
    doc,
    extensions: hiddenHeaders({ enabled: true, matcher: compileHeaderMatcher(["etag"]) }),
  });
  const el = { closest: (sel) => (sel === ".cm-editor" ? el : null) };
  const viewAt = (pos) => ({ state, posAtCoords: () => pos });

  assert.equal(headerAtContext(el, () => viewAt(0), { x: 0, y: 0 }), null, "start line ignored");
  const hit = headerAtContext(el, () => viewAt(doc.indexOf("X-Trace-Id")), { x: 0, y: 0 });
  assert.equal(hit?.header.lowerName, "x-trace-id");
  assert.equal(headerAtContext(el, () => viewAt(doc.indexOf("X-Body-Key")), { x: 0, y: 0 }), null, "body ignored");
});

test("isContextPress matches right-click everywhere and Ctrl+click on macOS only", () => {
  assert.equal(isContextPress({ button: 2, ctrlKey: false }, { mac: false }), true);
  assert.equal(isContextPress({ button: 2, ctrlKey: false }, { mac: true }), true);
  assert.equal(isContextPress({ button: 0, ctrlKey: true }, { mac: true }), true);
  assert.equal(isContextPress({ button: 0, ctrlKey: true }, { mac: false }), false);
  assert.equal(isContextPress({ button: 0, ctrlKey: false }, { mac: true }), false);
});

test("resolveContextSelection preserves a fresh mousedown selection in the same editor even if contextmenu lost or shrank it", () => {
  const editorA = {};
  const editorB = {};
  const captured = { editor: editorA, view: {}, text: "SGVsbG8gV29ybGQ=" };
  const shrunk = { editor: editorA, view: {}, text: "SGVsbG8" };
  const pending = { editor: editorA, selection: captured, at: 1000 };

  assert.equal(resolveContextSelection(null, pending, { editor: editorA, now: 1200 }), captured);
  assert.equal(resolveContextSelection(shrunk, pending, { editor: editorA, now: 1200 }), captured);
  assert.equal(resolveContextSelection(null, pending, { editor: editorB, now: 1200 }), null);
  assert.equal(resolveContextSelection(shrunk, pending, { editor: editorA, now: 4000 }), shrunk);
  assert.equal(resolveContextSelection(shrunk, null, { editor: editorA, now: 1200 }), shrunk);
});

test("selectionAt handles a text node target via its parentElement", () => {
  const { el, view, findView } = editor({ from: 4, to: 9, doc: "GET /login HTTP/1.1" });
  const textNode = { nodeType: 3, parentElement: el };
  assert.deepEqual(selectionAt(textNode, findView), { editor: el, view, text: "/logi" });
});
