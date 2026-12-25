import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { javascript } from "@codemirror/lang-javascript";
import { createEditFlusher } from "./flush.js";

test("createEditFlusher flushes pending inputs for the named extension only and cleans up on unregister", () => {
  const flusher = createEditFlusher();
  const seen = [];
  const offA1 = flusher.register("extA", () => seen.push("a1"));
  const offA2 = flusher.register("extA", () => seen.push("a2"));
  const offB = flusher.register("extB", () => seen.push("b"));

  flusher.flush("extA");
  assert.deepEqual(seen, ["a1", "a2"]);

  offA1();
  seen.length = 0;
  flusher.flush("extA");
  assert.deepEqual(seen, ["a2"]);

  offA2();
  offB();
  seen.length = 0;
  flusher.flush("extA");
  flusher.flush("extB");
  assert.deepEqual(seen, []);
});

test("javascript() creates a valid CodeMirror EditorState for extension editors", () => {
  const state = EditorState.create({ doc: "let a = 1;", extensions: [javascript()] });
  assert.equal(state.doc.toString(), "let a = 1;");
});
