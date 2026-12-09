import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { holdsSelection } from "./editorSelection.js";

const doc = "GET /probe.txt HTTP/1.1\nHost: example.test";

function view(selection, hasFocus = true) {
  return { hasFocus, state: EditorState.create({ doc, selection, extensions: EditorState.allowMultipleSelections.of(true) }) };
}

test("a focused editor with selected text holds the touch", () => {
  assert.equal(holdsSelection(view(EditorSelection.single(4, 10))), true);
});

test("a caret does not", () => {
  assert.equal(holdsSelection(view(EditorSelection.single(4))), false);
});

test("a blurred editor's leftover selection does not", () => {
  assert.equal(holdsSelection(view(EditorSelection.single(4, 10), false)), false);
});

test("any non-empty range among several counts", () => {
  const ranges = EditorSelection.create([EditorSelection.cursor(1), EditorSelection.range(4, 10)]);
  assert.equal(holdsSelection(view(ranges)), true);
});

test("no editor does not", () => {
  assert.equal(holdsSelection(null), false);
  assert.equal(holdsSelection(undefined), false);
});
