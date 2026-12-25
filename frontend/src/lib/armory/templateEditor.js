// CodeMirror helpers for Armory's TemplateEditor. Pure JS, for `node --test`.
import { EditorSelection, EditorState, Prec, StateEffect, StateField, Transaction } from "@codemirror/state";

// Records the selection ranges right after the first `@` was prepended to a
// non-empty selection, so a second `@` immediately completes `@@...@@` around
// the highlighted text instead of replacing it. Mapping keeps the ranges valid
// when a sequential filter (such as templateLengthFollows changing
// Content-Length's digit count) edits text before the selection.
const setPendingWrap = StateEffect.define({
  map: (ranges, mapping) =>
    ranges && ranges.map((r) => ({ from: mapping.mapPos(r.from, 1), to: mapping.mapPos(r.to, -1) })),
});

const pendingWrapField = StateField.define({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setPendingWrap)) return effect.value;
    }
    if (tr.docChanged || tr.selection) return null;
    return value;
  },
});

function matchedSelectionInsert(tr) {
  const ranges = tr.startState.selection.ranges;
  if (ranges.length === 0 || ranges.some((r) => r.empty)) return null;

  let text = null;
  let index = 0;
  let valid = true;

  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (!valid || index >= ranges.length) {
      valid = false;
      return;
    }
    const range = ranges[index++];
    const insertText = inserted.toString();
    if (fromA !== range.from || toA !== range.to) {
      valid = false;
      return;
    }
    if (text === null) {
      text = insertText;
    } else if (text !== insertText) {
      valid = false;
    }
  });

  if (!valid || index !== ranges.length) return null;
  return text;
}

function isPendingMatch(state) {
  const pending = state.field(pendingWrapField, false);
  const ranges = state.selection.ranges;
  if (!pending || pending.length !== ranges.length) return false;
  for (let i = 0; i < ranges.length; i++) {
    const p = pending[i];
    const r = ranges[i];
    if (p.from !== r.from || p.to !== r.to) return false;
    if (r.from < 1 || state.doc.sliceString(r.from - 1, r.from) !== "@") return false;
  }
  return true;
}

// CodeMirror runs transaction filters from lowest precedence to highest, so
// Prec.low ensures markerWrapFilter sees the raw selection replacement before
// templateLengthFollows appends a sequential Content-Length update.
const markerWrapFilter = Prec.low(
  EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || tr.startState.readOnly) return tr;
  if (tr.isUserEvent("input.type.compose")) return tr;

  const isType = tr.isUserEvent("input.type");
  const isPaste = tr.isUserEvent("input.paste");
  if (!isType && !isPaste) return tr;

  const insert = matchedSelectionInsert(tr);
  if (insert !== "@" && insert !== "@@") return tr;

  const state = tr.startState;
  const userEvent = tr.annotation(Transaction.userEvent);

  if (insert === "@@") {
    const next = state.changeByRange((range) => ({
      changes: [
        { from: range.from, insert: "@@" },
        { from: range.to, insert: "@@" },
      ],
      range: EditorSelection.cursor(range.to + 4),
    }));
    return {
      ...next,
      effects: setPendingWrap.of(null),
      userEvent,
      scrollIntoView: tr.scrollIntoView,
    };
  }

  // Single `@` only starts or finishes the two-keystroke wrap on typing (not paste).
  if (!isType) return tr;

  if (isPendingMatch(state)) {
    const next = state.changeByRange((range) => ({
      changes: [
        { from: range.from, insert: "@" },
        { from: range.to, insert: "@@" },
      ],
      range: EditorSelection.cursor(range.to + 3),
    }));
    return {
      ...next,
      effects: setPendingWrap.of(null),
      userEvent,
      scrollIntoView: tr.scrollIntoView,
    };
  }

  const next = state.changeByRange((range) => ({
    changes: { from: range.from, insert: "@" },
    range: EditorSelection.range(range.anchor + 1, range.head + 1),
  }));
  const pending = next.selection.ranges.map((r) => ({ from: r.from, to: r.to }));
  return {
    ...next,
    effects: setPendingWrap.of(pending),
    userEvent,
    scrollIntoView: tr.scrollIntoView,
  };
  }),
);

/**
 * CodeMirror extension for Armory's TemplateEditor: when text is highlighted
 * and the researcher types or pastes `@@`, wraps each selection as
 * `@@<selection>@@` with the cursor placed after the closing `@@`.
 */
export const armoryMarkerWrap = [pendingWrapField, markerWrapFilter];
