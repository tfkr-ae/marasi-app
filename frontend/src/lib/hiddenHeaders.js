// Collapses noisy HTTP headers in CodeMirror editors without altering the
// underlying request or response text. Contiguous matched header lines fold
// into a single clickable square-edged bar ("⋯ 6 headers hidden · show", or
// "(still sent)" in editable panes); clicking reveals that block in place.
//
// Performance: scans only the HTTP head lines via `doc.line(n)` and stops at
// the first blank line (never calls `doc.toString()`). Edits inside the body
// return the existing field state untouched in O(1).
import { EditorState, Facet, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import { EMPTY_HEADER_MATCHER, findHiddenHeaderRuns } from "./hiddenHeadersRules.js";

/** Reveals the collapsed header run at the given document position. */
export const revealHeaderRun = StateEffect.define({ map: (pos, changes) => changes.mapPos(pos) });

/** Reveals every collapsed header run in this editor instance. */
export const revealAllHeaders = StateEffect.define();

/** Re-collapses any temporarily revealed header runs in this editor instance. */
export const rehideAllHeaders = StateEffect.define();

const DEFAULT_CONFIG = Object.freeze({
  enabled: false,
  matcher: EMPTY_HEADER_MATCHER,
  editable: false,
  onCount: null,
});

const hiddenHeadersConfig = Facet.define({
  combine: (values) => values[values.length - 1] ?? DEFAULT_CONFIG,
});

const PREVIEW_LIMIT = 3;

function uniqueNames(names) {
  const out = [];
  const seen = new Set();
  for (const name of names) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

function summarizeHiddenNames(names) {
  const unique = uniqueNames(names);
  if (unique.length <= PREVIEW_LIMIT) return unique.join(", ");
  return `${unique.slice(0, PREVIEW_LIMIT).join(", ")}, +${unique.length - PREVIEW_LIMIT}`;
}

class HiddenHeadersWidget extends WidgetType {
  constructor(names, isEditable) {
    super();
    this.names = names;
    this.isEditable = isEditable;
  }

  eq(other) {
    if (this.isEditable !== other.isEditable || this.names.length !== other.names.length) return false;
    for (let i = 0; i < this.names.length; i++) {
      if (this.names[i] !== other.names[i]) return false;
    }
    return true;
  }

  toDOM(view) {
    const count = this.names.length;
    const noun = count === 1 ? "header" : "headers";
    const row = document.createElement("div");
    row.className = "cm-hidden-headers";
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "-1");
    row.dataset.hiddenCount = String(count);

    const summary = document.createElement("span");
    summary.className = "cm-hidden-headers-label";
    summary.textContent = `⋯ ${count} ${noun} hidden`;
    row.appendChild(summary);

    const preview = document.createElement("span");
    preview.className = "cm-hidden-headers-names";
    preview.textContent = `(${summarizeHiddenNames(this.names)})`;
    row.appendChild(preview);

    if (this.isEditable) {
      const note = document.createElement("span");
      note.className = "cm-hidden-headers-sent";
      note.textContent = "· still sent";
      row.appendChild(note);
    }

    const action = document.createElement("span");
    action.className = "cm-hidden-headers-action";
    action.textContent = "· show";
    row.appendChild(action);

    const list = this.names.join(", ");
    row.title = this.isEditable
      ? `Hidden headers (still sent with the message): ${list}. Click to show.`
      : `Hidden headers: ${list}. Click to show.`;

    row.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const pos = view.posAtDOM(row);
      view.dispatch({ effects: revealHeaderRun.of(pos) });
    });

    return row;
  }

  ignoreEvent(event) {
    return event.type === "mousedown";
  }
}

const overlaps = (ranges, from, to) => ranges.some((r) => r.from <= to && r.to >= from);

function buildFieldState(doc, cfg, revealed) {
  if (!cfg.enabled || !cfg.matcher || cfg.matcher.empty) {
    return {
      headEnd: 0,
      runs: [],
      decorations: Decoration.none,
      hiddenCount: 0,
      revealed: [],
      enabled: false,
      matcher: cfg.matcher,
      editable: cfg.editable,
    };
  }

  const { headEnd, runs } = findHiddenHeaderRuns(doc, cfg.matcher);
  if (runs.length === 0) {
    return {
      headEnd,
      runs: [],
      decorations: Decoration.none,
      hiddenCount: 0,
      revealed,
      enabled: true,
      matcher: cfg.matcher,
      editable: cfg.editable,
    };
  }

  const ranges = [];
  const activeRuns = [];
  let hiddenCount = 0;

  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    if (revealed.length > 0 && overlaps(revealed, run.from, run.to)) continue;
    const names = run.headers.map((h) => h.name);
    ranges.push(
      Decoration.replace({
        widget: new HiddenHeadersWidget(names, cfg.editable),
        block: true,
      }).range(run.from, run.to),
    );
    activeRuns.push(run);
    hiddenCount += run.headers.length;
  }

  return {
    headEnd,
    runs: activeRuns,
    decorations: ranges.length > 0 ? Decoration.set(ranges, true) : Decoration.none,
    hiddenCount,
    revealed,
    enabled: true,
    matcher: cfg.matcher,
    editable: cfg.editable,
  };
}

/**
 * StateField holding collapsed noisy-header runs and block replace decorations.
 * Exported so editor context menus can check whether an EditorView is an HTTP
 * editor participating in header hiding.
 */
export const hiddenHeadersField = StateField.define({
  create(state) {
    return buildFieldState(state.doc, state.facet(hiddenHeadersConfig), []);
  },
  update(value, tr) {
    const cfg = tr.state.facet(hiddenHeadersConfig);
    const configChanged =
      cfg.enabled !== value.enabled || cfg.matcher !== value.matcher || cfg.editable !== value.editable;

    let revealAll = false;
    let rehideAll = false;
    let revealPositions = null;

    for (let i = 0; i < tr.effects.length; i++) {
      const effect = tr.effects[i];
      if (effect.is(revealHeaderRun)) {
        if (!revealPositions) revealPositions = [];
        revealPositions.push(effect.value);
      } else if (effect.is(revealAllHeaders)) {
        revealAll = true;
      } else if (effect.is(rehideAllHeaders)) {
        rehideAll = true;
      }
    }

    if (!cfg.enabled || !cfg.matcher || cfg.matcher.empty) {
      if (!value.enabled && value.decorations === Decoration.none && value.revealed.length === 0) {
        return value;
      }
      return buildFieldState(tr.state.doc, cfg, []);
    }

    let replacedAll = false;
    let headTouched = false;
    if (tr.docChanged) {
      const oldLen = tr.startState.doc.length;
      const headBoundary = value.headEnd + 1;
      tr.changes.iterChanges((fromA, toA) => {
        if (fromA === 0 && toA === oldLen && oldLen > 0) replacedAll = true;
        if (fromA <= headBoundary) headTouched = true;
      });
    }

    // Fast path: body-only edit (or selection/scroll update) with no config or
    // effect changes touches zero head lines and allocates nothing.
    if (!configChanged && !headTouched && !replacedAll && !revealAll && !rehideAll && !revealPositions) {
      return value;
    }

    let revealed = replacedAll || rehideAll ? [] : value.revealed;
    if (tr.docChanged && !replacedAll && revealed.length > 0) {
      revealed = revealed
        .map((r) => ({ from: tr.changes.mapPos(r.from, 1), to: tr.changes.mapPos(r.to, -1) }))
        .filter((r) => r.to >= r.from);
    }

    if (revealPositions && value.runs.length > 0) {
      const added = [];
      for (const pos of revealPositions) {
        for (const run of value.runs) {
          const from = tr.docChanged ? tr.changes.mapPos(run.from) : run.from;
          const to = tr.docChanged ? tr.changes.mapPos(run.to) : run.to;
          if (pos >= from && pos <= to + 1) {
            added.push({ from, to });
          }
        }
      }
      if (added.length > 0) revealed = [...revealed, ...added];
    }

    if (revealAll) {
      const { runs } = findHiddenHeaderRuns(tr.state.doc, cfg.matcher);
      revealed = runs.map((r) => ({ from: r.from, to: r.to }));
    }

    // In editable editors, never collapse a header line the user is actively
    // typing or editing under their cursor, without letting `revealed` grow
    // with duplicate ranges across keystrokes.
    if (cfg.editable && headTouched && !replacedAll) {
      const cursor = tr.state.selection.main.head;
      const line = tr.state.doc.lineAt(cursor);
      if (!revealed.some((r) => r.from <= line.from && r.to >= line.to)) {
        revealed = [...revealed, { from: line.from, to: line.to }];
      }
    }

    return buildFieldState(tr.state.doc, cfg, revealed);
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field).decorations),
  ],
});

// In editable editors, pressing Backspace or Delete right at the boundary of a
// collapsed header run reveals the run instead of silently deleting hidden
// headers the tester couldn't see. Multi-line selections / full replacements
// still work normally.
const safeDeleteGuard = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr;
  const cfg = tr.startState.facet(hiddenHeadersConfig);
  if (!cfg.editable || !cfg.enabled) return tr;
  if (!tr.isUserEvent("delete.backward") && !tr.isUserEvent("delete.forward")) return tr;

  const field = tr.startState.field(hiddenHeadersField, false);
  if (!field || field.runs.length === 0) return tr;

  let changeCount = 0;
  let delFrom = 0;
  let delTo = 0;
  let hasInsert = false;
  tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    changeCount++;
    delFrom = fromA;
    delTo = toA;
    if (inserted.length > 0) hasInsert = true;
  });
  if (changeCount !== 1 || hasInsert) return tr;

  for (const run of field.runs) {
    // Atomic backspace/delete either targets [run.from, run.to] or includes the
    // single adjacent line break before/after the collapsed run.
    const hitsRun = delFrom >= Math.max(0, run.from - 1) && delTo <= run.to + 1 && delFrom <= run.to && delTo >= run.from;
    if (hitsRun) {
      return { effects: revealHeaderRun.of(run.from) };
    }
  }
  return tr;
});

const countReport = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.count = -1;
      this.report(view.state);
    }
    update(update) {
      this.report(update.state);
    }
    report(state) {
      const count = state.field(hiddenHeadersField, false)?.hiddenCount ?? 0;
      if (count === this.count) return;
      this.count = count;
      state.facet(hiddenHeadersConfig).onCount?.(count);
    }
  },
);

// The bar's styles. CodeMirror sizes a block widget's row in the line-number
// gutter from the widget's border box (getBoundingClientRect), which leaves
// out margins, so a vertical margin on the bar would lift every line number
// below it by that much. The 1px gap above and below is a transparent border
// that the background stops short of instead.
export const hiddenHeadersStyles = {
  ".cm-hidden-headers": {
    display: "flex",
    alignItems: "center",
    gap: "0.35rem",
    width: "100%",
    maxWidth: "100%",
    minWidth: "0",
    // Keep the placeholder's intrinsic inline size at zero so a long header
    // preview never widens CodeMirror's flex `.cm-content` or forces a
    // horizontal scrollbar when line wrapping is off.
    contain: "inline-size",
    boxSizing: "border-box",
    cursor: "pointer",
    padding: "1px 6px",
    borderRadius: "0",
    backgroundColor: "rgba(127, 127, 127, 0.14)",
    backgroundClip: "padding-box",
    borderTop: "1px solid transparent",
    borderBottom: "1px solid transparent",
    borderLeft: "2px solid rgba(127, 127, 127, 0.45)",
    opacity: "0.82",
    userSelect: "none",
    overflow: "hidden",
  },
  ".cm-hidden-headers:hover": {
    opacity: "1",
    backgroundColor: "rgba(127, 127, 127, 0.22)",
  },
  ".cm-hidden-headers-label": {
    flex: "0 0 auto",
    whiteSpace: "nowrap",
  },
  ".cm-hidden-headers-names": {
    flex: "0 1 auto",
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    opacity: "0.75",
  },
  ".cm-hidden-headers-sent": {
    flex: "0 0 auto",
    whiteSpace: "nowrap",
    opacity: "0.7",
    fontStyle: "italic",
  },
  ".cm-hidden-headers-action": {
    flex: "0 0 auto",
    whiteSpace: "nowrap",
    textDecoration: "underline",
    opacity: "0.9",
  },
};

const theme = EditorView.baseTheme(hiddenHeadersStyles);

/** Returns the currently collapsed header runs in `state` (for tests and inspection). */
export function collapsedHeaderRuns(state) {
  const field = state.field(hiddenHeadersField, false);
  return field ? field.runs.map((r) => ({ from: r.from, to: r.to, names: r.headers.map((h) => h.name) })) : [];
}

/** Returns the number of currently hidden header lines in `state`. */
export function hiddenHeaderCount(state) {
  return state.field(hiddenHeadersField, false)?.hiddenCount ?? 0;
}

/**
 * CodeMirror extension that collapses noisy HTTP headers without mutating the
 * document. Pass a precompiled `matcher` from `compileHeaderMatcher` so config
 * updates don't recompile rules per editor.
 */
export function hiddenHeaders({ enabled = false, matcher = EMPTY_HEADER_MATCHER, editable = false, onCount = null } = {}) {
  return [
    hiddenHeadersConfig.of({ enabled: Boolean(enabled), matcher, editable: Boolean(editable), onCount }),
    hiddenHeadersField,
    safeDeleteGuard,
    countReport,
    theme,
  ];
}
