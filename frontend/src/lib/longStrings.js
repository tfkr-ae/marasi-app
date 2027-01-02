// Folds long strings in a code editor, and wraps lines from what is left
// showing. A run of LONG_STRING_LIMIT characters without a space, quote or
// angle bracket (a base64 file in a JSON response, a data: URL) shows as a
// "… 2.4 MB · show" placeholder; clicking it shows the string. The text is
// unchanged, so selecting across a placeholder copies the whole string.
// "=", "&" and "," also end a run, so a form field's or a data: URL's value
// folds without its name; base64 has none of them but its closing "=".
//
// Wrapping follows the Wrap lines toggle and the Line wrapping setting (see
// lineWrap.js), counting only what shows: a folded string leaves its line
// short enough to wrap, and once it is shown a line over WRAP_LINE_LIMIT is
// not wrapped under "auto", as wrapping it freezes the page.
import { Facet, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import { WRAP_LINE_LIMIT } from "./lineWrap.js";
import { formatSize } from "./ledger/table.js";

/** Runs at least this long are folded. */
export const LONG_STRING_LIMIT = 10_000;

// Whitespace (as the pattern \s reads it), a quote, an angle bracket, "=",
// "&" or ",".
function endsRun(code) {
  if (code < 128) return code === 32 || (code >= 9 && code <= 13) || code === 34 || code === 39 || code === 60 || code === 62 || code === 61 || code === 38 || code === 44;
  return code >= 160 && /\s/.test(String.fromCharCode(code));
}

/**
 * The long runs in `text`, as { from, to } positions offset by `offset`.
 *
 * It looks back from where a long run would have to reach, so it skips most
 * of a line of short strings and never reads a character more than twice. As
 * a pattern ([^…]{10000,}) it froze the page: each run just short of the
 * limit was read again from every one of its characters.
 */
export function longRuns(text, offset = 0) {
  const runs = [];
  let from = 0;
  while (from + LONG_STRING_LIMIT <= text.length) {
    let last = from + LONG_STRING_LIMIT - 1;
    while (last >= from && !endsRun(text.charCodeAt(last))) last--;
    if (last >= from) {
      from = last + 1;
      continue;
    }
    let to = from + LONG_STRING_LIMIT;
    while (to < text.length && !endsRun(text.charCodeAt(to))) to++;
    runs.push({ from: offset + from, to: offset + to });
    from = to + 1;
  }
  return runs;
}

/** Shows the folded string that starts at the given position. */
export const unfoldLongString = StateEffect.define({ map: (pos, changes) => changes.mapPos(pos) });

/**
 * Settles the wrapping as it will be once the folded string at the given
 * position shows, keeping it folded. A click sends this a frame before
 * unfoldLongString: shown into a wrapped line, a long string is laid out
 * wrapped once (half a second for 2.5 MB) before the wrapping turns off.
 */
export const prepareUnfold = StateEffect.define({ map: (pos, changes) => changes.mapPos(pos) });

// { wrap, mode, onSuspend }: the Wrap lines toggle, the Line wrapping
// setting, and a callback told whether wrapping is suspended.
const wrapConfig = Facet.define({
  combine: (values) => values[values.length - 1] ?? { wrap: false, mode: "auto" },
});

class LongStringWidget extends WidgetType {
  constructor(length) {
    super();
    this.length = length;
  }
  eq(other) {
    return other.length === this.length;
  }
  toDOM(view) {
    const placeholder = document.createElement("span");
    placeholder.className = "cm-long-string";
    placeholder.textContent = `… ${formatSize(this.length)} · show`;
    placeholder.title = `${this.length.toLocaleString()} characters folded. Click to show them.`;
    placeholder.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const pos = view.posAtDOM(placeholder);
      view.dispatch({ effects: prepareUnfold.of(pos) });
      requestAnimationFrame(() => {
        if (view.dom.isConnected) view.dispatch({ effects: unfoldLongString.of(pos) });
      });
    });
    return placeholder;
  }
}

const fold = (run) => Decoration.replace({ widget: new LongStringWidget(run.to - run.from) }).range(run.from, run.to);

// Whether any tracked long raw line is still over WRAP_LINE_LIMIT once its folds are hidden.
function hasLongShowingLine(folds, longRawLines) {
  for (let i = 0; i < longRawLines.length; i++) {
    const { from, to } = longRawLines[i];
    let showing = to - from;
    if (showing <= WRAP_LINE_LIMIT) continue;
    folds.between(from, to, (foldFrom, foldTo) => {
      showing -= foldTo - foldFrom;
    });
    if (showing > WRAP_LINE_LIMIT) return true;
  }
  return false;
}

function folded(folds, open, longRawLines) {
  return { folds, open, longRawLines, longLine: hasLongShowingLine(folds, longRawLines) };
}

const overlaps = (ranges, from, to) => ranges.some((range) => range.from < to && range.to > from);

const MIN_LONG_LINE = Math.min(LONG_STRING_LIMIT, WRAP_LINE_LIMIT + 1);

function scanDocLongLines(doc, runs, longRawLines) {
  // Prune entire CodeMirror TextNode/TextLeaf subtrees whose total character
  // count (excluding newline separators) cannot possibly contain a single line
  // of length >= MIN_LONG_LINE. Cuts EditorState.create on 16 MB prettified
  // JSON from ~21 ms (allocating a 500k-element toJSON() array) to < 0.5 ms.
  if (doc.children || doc.text) {
    const stackNode = [doc];
    const stackPos = [0];
    while (stackNode.length > 0) {
      const node = stackNode.pop();
      let pos = stackPos.pop();
      if (node.length - (node.lines - 1) < MIN_LONG_LINE) continue;
      if (node.children) {
        const children = node.children;
        // Compute child offsets forward, then push in reverse so we visit in document order.
        let p = pos;
        const startIdx = stackNode.length;
        for (let i = 0; i < children.length; i++) {
          const ch = children[i];
          if (ch.length - (ch.lines - 1) >= MIN_LONG_LINE) {
            stackNode.push(ch);
            stackPos.push(p);
          }
          p += ch.length + 1;
        }
        // Reverse the newly pushed slice so pop() yields document order (required by Decoration.set).
        for (let lo = startIdx, hi = stackNode.length - 1; lo < hi; lo++, hi--) {
          const tn = stackNode[lo]; stackNode[lo] = stackNode[hi]; stackNode[hi] = tn;
          const tp = stackPos[lo]; stackPos[lo] = stackPos[hi]; stackPos[hi] = tp;
        }
      } else {
        const lines = node.text;
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const from = pos;
          const len = line.length;
          pos += len + 1;
          if (len >= LONG_STRING_LIMIT) {
            for (const run of longRuns(line, from)) runs.push(fold(run));
          }
          if (len > WRAP_LINE_LIMIT) {
            longRawLines.push({ from, to: from + len });
          }
        }
      }
    }
    return;
  }
  let pos = 0;
  for (const line of doc.toJSON()) {
    const from = pos;
    const len = line.length;
    pos += len + 1;
    if (len >= LONG_STRING_LIMIT) {
      for (const run of longRuns(line, from)) runs.push(fold(run));
    }
    if (len > WRAP_LINE_LIMIT) {
      longRawLines.push({ from, to: from + len });
    }
  }
}

// { folds, open, longRawLines, longLine }: the folded strings, the shown ones
// (kept shown through edits), raw lines longer than WRAP_LINE_LIMIT (maintained
// incrementally on edits so keystrokes never rescan the whole document), and
// whether a showing line is over WRAP_LINE_LIMIT.
const longStringField = StateField.define({
  create(state) {
    const runs = [];
    const longRawLines = [];
    scanDocLongLines(state.doc, runs, longRawLines);
    return folded(Decoration.set(runs), [], longRawLines);
  },
  update(value, tr) {
    let { folds, open, longRawLines } = value;
    let changed = false;
    if (tr.docChanged) {
      changed = true;
      let replacedAll = false;
      tr.changes.iterChanges((fromA, toA) => {
        if (fromA === 0 && toA === tr.startState.doc.length) replacedAll = true;
      });
      if (replacedAll) return longStringField.create(tr.state);
      folds = folds.map(tr.changes);
      open = open
        .map((range) => ({ from: tr.changes.mapPos(range.from, 1), to: tr.changes.mapPos(range.to, -1) }))
        .filter((range) => range.to > range.from);
      // Collect touched line spans once and update both folds and longRawLines
      // incrementally on only the edited lines.
      const touchedSpans = [];
      const added = [];
      const doc = tr.state.doc;
      tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
        const startLine = doc.lineAt(fromB);
        const endLine = toB <= startLine.to ? startLine : doc.lineAt(toB);
        const spanFrom = startLine.from;
        const spanTo = endLine.to;
        const prev = touchedSpans[touchedSpans.length - 1];
        if (prev && spanFrom <= prev.to + 1) {
          prev.to = Math.max(prev.to, spanTo);
          prev.endNum = Math.max(prev.endNum, endLine.number);
        } else {
          touchedSpans.push({ from: spanFrom, to: spanTo, startNum: startLine.number, endNum: endLine.number });
        }
      });
      const addedLongLines = [];
      for (let s = 0; s < touchedSpans.length; s++) {
        const span = touchedSpans[s];
        for (let n = span.startNum; n <= span.endNum; n++) {
          const line = doc.line(n);
          const len = line.length;
          if (len > WRAP_LINE_LIMIT) addedLongLines.push({ from: line.from, to: line.to });
          if (len < LONG_STRING_LIMIT) continue;
          for (const run of longRuns(line.text, line.from)) {
            let taken = overlaps(open, run.from, run.to) || overlaps(added, run.from, run.to);
            folds.between(run.from, run.to, () => {
              taken = true;
            });
            if (!taken) added.push(run);
          }
        }
      }
      if (added.length) folds = folds.update({ add: added.map(fold), sort: true });
      longRawLines = longRawLines
        .map(({ from, to }) => ({ from: tr.changes.mapPos(from, 1), to: tr.changes.mapPos(to, -1) }))
        .filter(({ from, to }) => to - from > WRAP_LINE_LIMIT && !overlaps(touchedSpans, from, to))
        .concat(addedLongLines);
    }
    for (const effect of tr.effects) {
      if (!effect.is(unfoldLongString)) continue;
      folds.between(effect.value, effect.value, (from, to) => {
        open = [...open, { from, to }];
      });
      folds = folds.update({ filter: (from, to) => !(from <= effect.value && effect.value <= to) });
      changed = true;
    }
    let next = changed ? folded(folds, open, longRawLines) : value;
    for (const effect of tr.effects) {
      if (!effect.is(prepareUnfold) || next.longLine) continue;
      const rest = folds.update({ filter: (from, to) => !(from <= effect.value && effect.value <= to) });
      if (hasLongShowingLine(rest, longRawLines)) next = { ...next, longLine: true };
    }
    return next;
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.folds),
    EditorView.atomicRanges.of((view) => view.state.field(field).folds),
  ],
});

/** The folded strings, as { from, to } positions. */
export function foldedLongStrings(state) {
  const ranges = [];
  state.field(longStringField).folds.between(0, state.doc.length, (from, to) => {
    ranges.push({ from, to });
  });
  return ranges;
}

/** Whether Wrap lines is on but a showing line is too long to wrap under the setting. */
export function wrapSuspendedIn(state) {
  const { wrap, mode } = state.facet(wrapConfig);
  return Boolean(wrap) && mode !== "enabled" && state.field(longStringField).longLine;
}

// The editor's wrapping: what EditorView.lineWrapping adds, when it applies.
const wrapping = EditorView.contentAttributes.compute([wrapConfig, longStringField], (state) => {
  const { wrap, mode } = state.facet(wrapConfig);
  const wraps = Boolean(wrap) && (mode === "enabled" || !state.field(longStringField).longLine);
  return wraps ? { class: "cm-lineWrapping" } : {};
});

// Tells onSuspend whether wrapping is suspended, when the editor opens on a
// text and whenever that changes.
const suspendReport = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.suspended = null;
      this.report(view.state);
    }
    update(update) {
      this.report(update.state);
    }
    report(state) {
      const suspended = wrapSuspendedIn(state);
      if (suspended === this.suspended) return;
      this.suspended = suspended;
      state.facet(wrapConfig).onSuspend?.(suspended);
    }
  },
);

const theme = EditorView.baseTheme({
  ".cm-long-string": {
    cursor: "pointer",
    padding: "0 4px",
    margin: "0 1px",
    borderRadius: "0",
    backgroundColor: "rgba(127, 127, 127, 0.18)",
    opacity: "0.8",
  },
  ".cm-long-string:hover": { opacity: "1" },
});

/**
 * Folds long strings and wraps lines. Use it instead of the editor's own
 * lineWrapping. `wrap` is the Wrap lines toggle, `mode` the Line wrapping
 * setting, and `onSuspend(suspended)` hears whether a long showing line
 * stopped wrapping.
 */
export function longStrings({ wrap, mode, onSuspend } = {}) {
  return [wrapConfig.of({ wrap, mode, onSuspend }), longStringField, wrapping, suspendReport, theme];
}
