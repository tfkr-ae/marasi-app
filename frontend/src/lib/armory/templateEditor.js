// CodeMirror helpers for Armory's TemplateEditor. Pure JS, for `node --test`.
import { EditorSelection, EditorState, Prec, StateEffect, StateField, Transaction } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { docOffsetOf } from "../prettify/lineEndings.js";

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

  const changes = [];
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    changes.push({ from, to, text: inserted.toString() });
  });
  if (changes.length !== ranges.length) return null;

  const text = changes[0].text;
  return changes.every((c, i) => c.from === ranges[i].from && c.to === ranges[i].to && c.text === text) ? text : null;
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
  // Single `@` only starts or finishes the two-keystroke wrap on typing (not paste).
  if (insert === "@" && !isType) return tr;

  const state = tr.startState;
  const userEvent = tr.annotation(Transaction.userEvent);
  const wraps = insert === "@@" || isPendingMatch(state);
  const next = state.changeByRange((range) =>
    wraps
      ? {
          changes: [
            { from: range.from, insert },
            { from: range.to, insert: "@@" },
          ],
          range: EditorSelection.cursor(range.to + insert.length + 2),
        }
      : {
          changes: { from: range.from, insert: "@" },
          range: EditorSelection.range(range.anchor + 1, range.head + 1),
        },
  );
  const pending = wraps ? null : next.selection.ranges.map((r) => ({ from: r.from, to: r.to }));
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

/**
 * Sets external preview highlight spans (`{ from, to, kind?: "add" | "focus" }[]`
 * in CodeMirror document offsets) shown while hovering Mark controls or parameters.
 */
export const setPreviewHighlights = StateEffect.define();

class EmptyPreviewWidget extends WidgetType {
  constructor(kind) {
    super();
    this.kind = kind;
  }
  eq(other) {
    return other.kind === this.kind;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = `cm-armory-preview-empty cm-armory-preview-${this.kind}`;
    el.setAttribute("aria-hidden", "true");
    return el;
  }
}

const addMark = Decoration.mark({ class: "cm-armory-preview-add" });
const focusMark = Decoration.mark({ class: "cm-armory-preview-focus" });
const addEmpty = Decoration.widget({ widget: new EmptyPreviewWidget("add"), side: 1 });
const focusEmpty = Decoration.widget({ widget: new EmptyPreviewWidget("focus"), side: 1 });

const previewHighlightField = StateField.define({
  create: () => Decoration.none,
  update(decos, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setPreviewHighlights)) {
        const docLen = tr.state.doc.length;
        const sorted = (effect.value || [])
          .map((r) => ({
            from: Math.max(0, Math.min(r.from, docLen)),
            to: Math.max(0, Math.min(r.to, docLen)),
            kind: r.kind === "add" ? "add" : "focus",
          }))
          .filter((r) => r.to >= r.from)
          .sort((a, b) => a.from - b.from || a.to - b.to);
        const ranges = [];
        let lastEnd = -1;
        for (const r of sorted) {
          if (r.from < lastEnd) continue;
          if (r.from === r.to) {
            if (r.from === lastEnd) continue;
            ranges.push((r.kind === "add" ? addEmpty : focusEmpty).range(r.from));
            lastEnd = r.from;
          } else {
            ranges.push((r.kind === "add" ? addMark : focusMark).range(r.from, r.to));
            lastEnd = r.to;
          }
        }
        return Decoration.set(ranges);
      }
    }
    if (tr.docChanged) return decos.map(tr.changes);
    return decos;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const previewHighlightTheme = EditorView.baseTheme({
  "&light .cm-armory-preview-focus": {
    backgroundColor: "rgba(59, 130, 246, 0.22)",
    outline: "1px solid rgba(37, 99, 235, 0.7)",
  },
  "&dark .cm-armory-preview-focus": {
    backgroundColor: "rgba(96, 165, 250, 0.24)",
    outline: "1px solid rgba(96, 165, 250, 0.75)",
  },
  "&light .cm-armory-preview-add": {
    backgroundColor: "rgba(245, 158, 11, 0.22)",
    outline: "1px dashed rgba(217, 119, 6, 0.85)",
  },
  "&dark .cm-armory-preview-add": {
    backgroundColor: "rgba(251, 191, 36, 0.2)",
    outline: "1px dashed rgba(251, 191, 36, 0.8)",
  },
  ".cm-armory-preview-empty": {
    display: "inline-block",
    width: "2px",
    height: "1em",
    margin: "0 -1px",
    verticalAlign: "text-bottom",
    pointerEvents: "none",
  },
});

/** CodeMirror extension rendering live hover/focus preview ranges in TemplateEditor. */
export const armoryPreviewHighlight = [previewHighlightField, previewHighlightTheme];

/** Maps `{ from, to, kind }` highlight ranges from raw `text` offsets to CodeMirror document offsets. */
export function mapRangesToDoc(text, ranges) {
  if (!ranges?.length) return [];
  const source = text || "";
  return ranges
    .map((r) => ({
      from: docOffsetOf(source, r.from),
      to: docOffsetOf(source, r.to),
      kind: r.kind || "focus",
    }))
    .sort((a, b) => a.from - b.from || a.to - b.to);
}
