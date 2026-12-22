import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text } from "@codemirror/state";
import { textInSlices } from "./editorText.js";

test("a sliced text is the document CodeMirror makes of the whole string", async () => {
  for (const text of ["", "one", "a\nb\n", "\n\n\n", "a\r\nb\rc\nd", "GET / HTTP/1.1\r\nHost: a\r\n\r\n{\n  \"a\": 1\n}", "x".repeat(50), "ab\r\n".repeat(20)]) {
    for (const size of [1, 2, 3, 7, 1000]) {
      const sliced = await textInSlices(text, { size });
      const whole = EditorState.create({ doc: text }).doc;
      assert.ok(sliced instanceof Text);
      assert.ok(sliced.eq(whole), JSON.stringify({ text, size }));
    }
  }
});

test("other work runs between two slices", async () => {
  let ran = 0;
  const other = setInterval(() => ran++, 0);
  await textInSlices("line\n".repeat(400_000), { size: 100_000 });
  clearInterval(other);
  assert.ok(ran > 0);
});

test("an aborted text stops at the next slice", async () => {
  const controller = new AbortController();
  const text = textInSlices("line\n".repeat(1000), { size: 100, signal: controller.signal });
  controller.abort();
  await assert.rejects(text, { name: "AbortError" });
});
