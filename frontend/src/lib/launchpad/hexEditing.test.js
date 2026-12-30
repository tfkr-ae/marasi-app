import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { redo, undo } from "@codemirror/commands";
import { layHex } from "./hex.js";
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
      for (const listener of tr.state.facet(EditorView.updateListener)) listener({ view, startState, state: tr.state, docChanged: tr.docChanged, transactions: [tr] });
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
  assert.equal(pane.shown(), "47 45| 54 20\n2f");
  redo(pane.view);
  assert.equal(pane.shown(), "47 45 0a| 54\n20 2f");
});

// The history compares each change of an edit with each of the one before, so
// a change per row takes seconds in a large message.
test("a byte that moves every later row is a few changes, and one undo takes back what was typed at once", () => {
  const pane = setup(layHex(new Uint8Array(400), 4));
  const { doc } = pane.view.state;
  pane.view.dispatch({ selection: { anchor: doc.line(50).from } });
  for (const char of "0a0d") {
    const tr = pane.view.state.update(pane.view.state.replaceSelection(char), { userEvent: "input.type", annotations: Transaction.time.of(1) });
    let ranges = 0;
    tr.changes.iterChangedRanges(() => ranges++, true);
    assert.ok(ranges < 5, `${ranges} changes`);
    pane.view.dispatch(tr);
  }
  assert.equal(offsetOf(pane.view.state, 101), "0190");
  undo(pane.view);
  assert.ok(pane.view.state.doc.eq(doc));
});

test("a cursor past an edit keeps its byte when the rows move", () => {
  const pane = setup("47 45 54 20\n2f 2f 20 48\n54 5|4 50 2f\n31");
  pane.view.dispatch({ changes: { from: 0, insert: "0a " } });
  assert.equal(pane.shown(), "0a 47 45 54\n20 2f 2f 20\n48 54 5|4 50\n2f 31");

  const multi = EditorState.create({
    doc: "47 45 54 20\n2f 2f 20 48\n54 54 50 2f\n31",
    selection: EditorSelection.create([EditorSelection.cursor(6), EditorSelection.cursor(28)]),
    extensions: [EditorState.allowMultipleSelections.of(true), hexEditing({ perRow: 4 })],
  });
  const next = multi.update({ changes: { from: 0, insert: "0a " } }).state;
  assert.equal(next.doc.toString(), "0a 47 45 54\n20 2f 2f 20\n48 54 54 50\n2f 31");
  assert.deepEqual(
    next.selection.ranges.map((r) => r.head),
    [9, 31],
  );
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
  const pane = setup("47 45 54 20\n2f 2f| 20 48\n54 54 50 2f\n31");
  pane.type("0a");
  setPerRow(pane.view, 2);
  assert.equal(pane.view.state.doc.toString(), "47 45\n54 20\n2f 2f\n0a 20\n48 54\n54 50\n2f 31");
  undo(pane.view);
  assert.equal(pane.view.state.doc.toString(), "47 45\n54 20\n2f 2f\n20 48\n54 54\n50 2f\n31");
  redo(pane.view);
  assert.equal(pane.view.state.doc.toString(), "47 45\n54 20\n2f 2f\n0a 20\n48 54\n54 50\n2f 31");
});

test("each row's offset counts the bytes before it, whatever is half typed", () => {
  const pane = setup("47 45 54 20\n2f 2f\n20");
  assert.deepEqual([1, 2, 3].map((line) => offsetOf(pane.view.state, line)), ["0000", "0004", "0006"]);
  pane.type("4");
  assert.equal(offsetOf(pane.view.state, 2), "0005");
});
