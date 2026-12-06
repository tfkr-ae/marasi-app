import { test } from "node:test";
import assert from "node:assert/strict";
import { basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { appKeys } from "./editorKeys.js";

// Presses `key` in an editor holding `state`, as CodeMirror's keymap does:
// each binding for it runs in precedence order until one handles the key.
function press(state, key) {
  const target = { state, dispatch: (tr) => (target.state = tr.state) };
  for (const binding of state.facet(keymap).flat()) {
    if (binding.key === key && binding.run?.(target)) break;
  }
  return target.state;
}

function typed(extensions, text) {
  const state = EditorState.create({ extensions });
  return state.update({ changes: { from: 0, insert: text }, userEvent: "input.type" }).state;
}

test("the editor's own Mod-Enter inserts a blank line, which would mutate text before Launch or Forward", () => {
  assert.equal(press(typed([basicSetup], "draft"), "Mod-Enter").doc.toString(), "draft\n");
});

test("⌘↩ and ⌘⇧↩ leave the editor text untouched so the app's execute/forward actions run cleanly", () => {
  assert.equal(press(typed([basicSetup, appKeys], "draft"), "Mod-Enter").doc.toString(), "draft");
  assert.equal(press(typed([basicSetup, appKeys], "draft"), "Mod-Shift-Enter").doc.toString(), "draft");
});
