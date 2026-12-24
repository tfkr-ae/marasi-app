import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { deleteDigit, hexEditing, offsetOf, setPerRow } from "./hexEditing.js";

// What the module uses of an editor's view. "|" is the cursor.
function setup(shown, perRow = 4) {
  const at = shown.indexOf("|");
  const view = {
    state: EditorState.create({ doc: shown.replace("|", ""), selection: { anchor: Math.max(at, 0) }, extensions: hexEditing({ perRow }) }),
    dispatch(...specs) {
      const startState = view.state;
      const tr = specs[0]?.state ? specs[0] : startState.update(...specs);
      view.state = tr.state;
      for (const listener of tr.state.facet(EditorView.updateListener)) listener({ view, startState, state: tr.state, docChanged: tr.docChanged });
    },
  };
  return {
    view,
    type(text) {
      for (const char of text) view.dispatch(view.state.update(view.state.replaceSelection(char), { userEvent: "input.type" }));
    },
    shown() {
      const { doc, selection } = view.state;
      const text = doc.toString();
      return `${text.slice(0, selection.main.head)}|${text.slice(selection.main.head)}`;
    },
  };
}

test("a byte typed between others takes its place once it is whole, and the rows close up", () => {
  const pane = setup("47 45| 54 20\n2f");
  pane.type("0");
  assert.equal(pane.shown(), "47 450| 54 20\n2f");
  pane.type("a");
  assert.equal(pane.shown(), "47 45 0a| 54\n20 2f");
  pane.type("0d0a");
  assert.equal(pane.shown(), "47 45 0a 0d\n0a| 54 20 2f");
});

test("undo takes a byte back with the layout it made", () => {
  const pane = setup("47 45| 54 20\n2f");
  pane.type("0a");
  undo(pane.view);
  assert.equal(pane.shown().replace("|", ""), "47 45 54 20\n2f");
});

test("deleting passes over the space between bytes", () => {
  const back = setup("47 45 |54");
  deleteDigit(-1)(back.view);
  assert.equal(back.shown(), "47 4| 54");
  deleteDigit(-1)(back.view);
  assert.equal(back.shown(), "47| 54");
  const forward = setup("47|\n45 54");
  deleteDigit(1)(forward.view);
  deleteDigit(1)(forward.view);
  assert.equal(forward.shown().replace("|", ""), "47 54");
  assert.equal(deleteDigit(-1)(setup("|47").view), false);
});

test("another row width lays the bytes out again, and undo still brings bytes back whole", () => {
  const pane = setup("47 45 54 20\n2f|");
  pane.type("0a");
  setPerRow(pane.view, 2);
  assert.equal(pane.view.state.doc.toString(), "47 45\n54 20\n2f 0a");
  undo(pane.view);
  assert.equal(pane.view.state.doc.toString(), "47 45\n54 20\n2f");
});

test("each row's offset counts the bytes before it, whatever is half typed", () => {
  const pane = setup("47 45 54 20\n2f 2f\n20");
  assert.deepEqual([1, 2, 3].map((line) => offsetOf(pane.view.state, line)), ["0000", "0004", "0006"]);
  pane.type("4");
  assert.equal(offsetOf(pane.view.state, 2), "0005");
});
