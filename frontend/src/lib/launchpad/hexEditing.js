// Bytes as hex in a CodeMirror editor: offsets in the gutter, hex to type in
// and readable characters beside it (HexPane.svelte draws it). Whole hex is
// laid out again after each edit, which only moves the space between bytes; a
// half-typed byte leaves everything where it is. The editor's own history is
// Hex's undo.
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { Compartment, EditorState, Facet, StateField, Transaction } from "@codemirror/state";
import { Decoration, drawSelection, EditorView, keymap, lineNumbers, ViewPlugin, WidgetType } from "@codemirror/view";
import { hexProblem, hexToBytes, layoutChanges, readable, tidyHex } from "./hex.js";

const perRowOf = Facet.define({ combine: ([first]) => first ?? 16 });
const row = new Compartment();

// The changes that lay `doc` out, none while it isn't whole hex.
function layoutOf(doc, perRow) {
  const text = doc.toString();
  return hexProblem(text) ? [] : layoutChanges(text, perRow);
}

const layOut = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr;
  const changes = layoutOf(tr.newDoc, tr.startState.facet(perRowOf));
  return changes.length ? [tr, { changes, sequential: true }] : tr;
});

// Undo skips that filter, and may bring back rows of another width.
const layOutUndone = EditorView.updateListener.of(({ view, docChanged }) => {
  if (!docChanged) return;
  const changes = layoutOf(view.state.doc, view.state.facet(perRowOf));
  if (changes.length) view.dispatch({ changes, filter: false, annotations: Transaction.addToHistory.of(false) });
});

/** Lays the bytes out `perRow` to a row, which is no edit. */
export function setPerRow(view, perRow) {
  if (view.state.facet(perRowOf) === perRow) return;
  view.dispatch({
    changes: layoutOf(view.state.doc, perRow),
    effects: row.reconfigure(perRowOf.of(perRow)),
    filter: false,
    annotations: Transaction.addToHistory.of(false),
  });
}

// How many bytes come before each line, a half-typed one counted.
function countBytes(doc) {
  const before = [];
  let count = 0;
  for (const line of doc.iterLines()) {
    before.push(count);
    for (const digits of line.matchAll(/\S+/g)) count += Math.ceil(digits[0].length / 2);
  }
  return before;
}
const offsets = StateField.define({
  create: ({ doc }) => countBytes(doc),
  update: (value, tr) => (tr.docChanged ? countBytes(tr.newDoc) : value),
});

/** The offset of the first byte on line `number`, in hex. */
export function offsetOf(state, number) {
  const before = state.field(offsets);
  return (before[number - 1] ?? before.at(-1)).toString(16).padStart(4, "0");
}

/** Backspace (`side` -1) or Delete (1) of the digit past the space beside the cursor. */
export const deleteDigit = (side) => (view) => {
  const { state } = view;
  const { empty, head } = state.selection.main;
  if (!empty) return false;
  let at = head;
  const next = () => (side < 0 ? state.sliceDoc(Math.max(0, at - 1), at) : state.sliceDoc(at, at + 1));
  while (/^\s$/.test(next())) at += side;
  if (!next()) return false;
  const digit = { from: Math.min(at, at + side), to: Math.max(at, at + side) };
  view.dispatch({ changes: digit, selection: { anchor: digit.from }, userEvent: side < 0 ? "delete.backward" : "delete.forward", scrollIntoView: true });
  return true;
};

class Readable extends WidgetType {
  constructor(text, overlong) {
    super();
    this.text = text;
    this.overlong = overlong;
  }
  eq(other) {
    return other.text === this.text && other.overlong === this.overlong;
  }
  toDOM() {
    const chars = document.createElement("span");
    chars.className = `cm-hex-text${this.overlong ? " cm-hex-text-after" : ""}`;
    chars.textContent = this.text;
    chars.setAttribute("aria-hidden", "true");
    return chars;
  }
}

function readableIn(view) {
  const perRow = view.state.facet(perRowOf);
  const widgets = [];
  let done = -1; // Two visible ranges can share a line.
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = view.state.doc.lineAt(pos);
      const bytes = line.from > done ? hexToBytes(line.text) : null;
      if (bytes?.length) widgets.push(Decoration.widget({ widget: new Readable(readable(bytes), line.length > perRow * 3), side: 1 }).range(line.to));
      done = line.from;
      pos = line.to + 1;
    }
  }
  return Decoration.set(widgets);
}
const readableText = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.shown = readableIn(view);
    }
    update({ docChanged, viewportChanged, view, startState, state }) {
      if (docChanged || viewportChanged || startState.facet(perRowOf) !== state.facet(perRowOf)) this.shown = readableIn(view);
    }
  },
  { decorations: ({ shown }) => shown },
);

const look = EditorView.baseTheme({
  ".cm-line": { position: "relative" },
  ".cm-hex-text": {
    position: "absolute",
    left: "calc(var(--hex-row) * 3ch + 1ch)",
    opacity: "0.6",
    whiteSpace: "pre",
    pointerEvents: "none",
    userSelect: "none",
  },
  ".cm-hex-text-after": { position: "static", marginLeft: "2ch" },
  ".cm-content": { minWidth: "calc(var(--hex-row) * 4ch + 2ch)" },
});

/** The extension of an editor whose text is `layHex(bytes, perRow)`. */
export const hexEditing = ({ perRow }) => [
  row.of(perRowOf.of(perRow)),
  layOut,
  layOutUndone,
  offsets,
  history(),
  keymap.of([
    { key: "Backspace", run: deleteDigit(-1) },
    { key: "Delete", run: deleteDigit(1) },
    ...defaultKeymap,
    ...historyKeymap,
  ]),
  EditorView.clipboardInputFilter.of(tidyHex),
  EditorView.contentAttributes.of({ autocapitalize: "off", autocorrect: "off", spellcheck: "false" }),
  EditorView.editorAttributes.of((view) => ({ style: `--hex-row: ${view.state.facet(perRowOf)}` })),
  lineNumbers({ formatNumber: (number, state) => offsetOf(state, number) }),
  drawSelection(),
  readableText,
  look,
];
