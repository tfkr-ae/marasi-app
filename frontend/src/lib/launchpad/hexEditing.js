// Bytes as hex in a CodeMirror editor: offsets in the gutter, hex to type in
// and readable characters beside it (HexPane.svelte draws it). Whole hex is
// laid out again after each edit, which only moves the space between bytes; a
// half-typed byte leaves everything where it is. The editor's own history is
// Hex's undo.
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { Compartment, EditorState, Facet, StateField, Transaction } from "@codemirror/state";
import { Decoration, drawSelection, EditorView, keymap, lineNumbers, ViewPlugin, WidgetType } from "@codemirror/view";
import { visibleLines } from "../visibleLines.js";
import { hexToBytes, isSpace, layoutChanges, readable, tidyHex } from "./hex.js";

const perRowOf = Facet.define({ combine: ([first]) => first ?? 16 });
const row = new Compartment();

// The changes that lay `doc` out, none while it isn't whole hex.
const layoutOf = (doc, perRow) => layoutChanges(doc.toString(), perRow);

// `changes` with each run of them that has no end of a selection in it made
// one change. A byte typed moves every row after it, and the history compares
// each change of an edit with each of the edit before: a change per row froze
// the app for seconds in a large message. An end of a selection inside a
// merged change would lose its place.
function merged(doc, changes, ranges) {
  const holds = (start, end) => ranges.some(({ from, to }) => (start <= from && from <= end) || (start <= to && to <= end));
  const runs = [];
  for (const change of changes) {
    const run = runs.at(-1);
    if (run && !holds(run[0].from, change.to)) run.push(change);
    else runs.push([change]);
  }
  return runs.map((run) => {
    if (run.length === 1) return run[0];
    const { from } = run[0];
    const { to } = run.at(-1);
    const text = doc.sliceString(from, to);
    let insert = "";
    let at = from;
    for (const change of run) {
      insert += text.slice(at - from, change.from - from) + change.insert;
      at = change.to;
    }
    return { from, to, insert };
  });
}

const layOut = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr;
  const changes = merged(tr.newDoc, layoutOf(tr.newDoc, tr.startState.facet(perRowOf)), tr.newSelection.ranges);
  return changes.length ? [tr, { changes, sequential: true }] : tr;
});

// Undo skips that filter, and may bring back rows of another width.
const layOutUndone = EditorView.updateListener.of(({ view, transactions }) => {
  if (!transactions.some((tr) => tr.isUserEvent("undo") || tr.isUserEvent("redo"))) return;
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

// How many bytes come before each line, a half-typed one counted. `before` has
// those of the lines up to the first one to count.
function countBytes(doc, before = [0]) {
  let count = before.at(-1);
  for (const line of doc.iterLines(before.length)) {
    let digits = 0;
    for (let at = 0; at < line.length; at++) {
      if (isSpace(line.charCodeAt(at))) digits = 0;
      else if (digits++ % 2 === 0) count++;
    }
    before.push(count);
  }
  before.pop();
  return before;
}
const offsets = StateField.define({
  create: ({ doc }) => countBytes(doc),
  update(value, tr) {
    if (!tr.docChanged) return value;
    let first = tr.startState.doc.length;
    tr.changes.iterChangedRanges((from) => (first = Math.min(first, from)));
    return countBytes(tr.newDoc, value.slice(0, tr.startState.doc.lineAt(first).number));
  },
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
  for (const line of visibleLines(view)) {
    const bytes = hexToBytes(line.text);
    if (bytes?.length) widgets.push(Decoration.widget({ widget: new Readable(readable(bytes), line.length > perRow * 3), side: 1 }).range(line.to));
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
