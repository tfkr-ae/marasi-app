// Marks a Ledger query's terms in a drawer editor (terms from laneTerms in
// matchedIn.js), in the lane's colour, so the text a pair matched on shows
// without a find. Each new text (another pair, Prettify turned over)
// scrolls the first match into view, showing the hidden header run or the
// folded long string it sits in. Until the reader scrolls, taps or types in
// the editor, a change in its size (a phone's pane laid out off screen, then
// shown; the drawer maximised; lines wrapping) scrolls the match back into
// view. `onCount` hears how many matches the text has, so the pane can say
// when none shows. A large text is read in slices, so its marks come a moment
// after it, and `onCount` hears null until then.
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import { hiddenHeadersField, revealHeaderRun } from "../hiddenHeaders.js";
import { foldedLongStrings, prepareUnfold, unfoldLongString } from "../longStrings.js";
import { SLICE } from "../editorText.js";
import { findMatches, findMatchesInSlices } from "./matchedIn.js";

/** At most this many matches are marked. */
export const MATCH_LIMIT = 1000;

const mark = Decoration.mark({ class: "cm-matched-term" });
const firstMark = Decoration.mark({ class: "cm-matched-term cm-matched-term-first" });

const themeByColor = new Map();
function matchThemeFor(color) {
  let cached = themeByColor.get(color);
  if (!cached) {
    cached = EditorView.theme({
      ".cm-matched-term": { backgroundColor: `color-mix(in srgb, ${color} 38%, transparent)` },
      ".cm-matched-term-first": { outline: `1px solid ${color}` },
    });
    themeByColor.set(color, cached);
  }
  return cached;
}

// The folded long string around `pos`, or undefined.
const foldAround = (state, pos) => {
  try {
    return foldedLongStrings(state).find((run) => pos >= run.from && pos < run.to);
  } catch {
    return undefined;
  }
};

// Shows the first match: its hidden header run and folded long string open,
// then scrolled to the middle of the pane.
function reveal(view, pos) {
  if (!view.dom.isConnected || pos > view.state.doc.length) return;
  const effects = [EditorView.scrollIntoView(pos, { y: "center" })];
  if (view.state.field(hiddenHeadersField, false)?.runs?.length) effects.unshift(revealHeaderRun.of(pos));
  const fold = foldAround(view.state, pos);
  if (fold) effects.unshift(prepareUnfold.of(fold.from));
  view.dispatch({ effects });
  if (!fold) return;
  requestAnimationFrame(() => {
    if (!view.dom.isConnected) return;
    view.dispatch({ effects: [unfoldLongString.of(fold.from), EditorView.scrollIntoView(pos, { y: "center" })] });
  });
}

/**
 * The extension that marks `terms` ([{ text } | { regex, flags }]) in the
 * lane's `color`; none for no terms. `onCount(n)` hears each text's count.
 */
export function matchedHighlight({ terms, color = "#d9a441", onCount = null } = {}) {
  if (!terms?.length) return [];
  const plugin = ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.scan(view);
      }
      update(update) {
        if (update.docChanged) return this.scan(update.view);
        if (!update.geometryChanged || this.handled || this.first == null) return;
        const { clientWidth, clientHeight } = update.view.scrollDOM;
        if (clientWidth === this.width && clientHeight === this.height) return;
        this.width = clientWidth;
        this.height = clientHeight;
        if (!clientWidth || !clientHeight) return;
        const view = update.view;
        const pos = this.first;
        requestAnimationFrame(() => {
          if (!view.dom.isConnected || this.handled || pos !== this.first || pos > view.state.doc.length) return;
          view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "center" }) });
        });
      }
      scan(view) {
        this.handled = false;
        this.width = view.scrollDOM.clientWidth;
        this.height = view.scrollDOM.clientHeight;
        this.reading?.abort();
        const { doc } = view.state;
        if (doc.length <= SLICE) return this.show(view, findMatches(doc.toString(), terms, MATCH_LIMIT));
        this.decorations = Decoration.none;
        this.first = null;
        this.scanned = (this.scanned ?? 0) + 1;
        onCount?.(null);
        const { signal } = (this.reading = new AbortController());
        findMatchesInSlices(doc, terms, MATCH_LIMIT, { signal }).then(
          (ranges) => {
            if (signal.aborted) return;
            this.show(view, ranges);
            // Draws them.
            view.dispatch({});
          },
          (error) => {
            if (!signal.aborted) console.error("Marking the query's terms failed:", error);
          },
        );
      }
      destroy() {
        this.reading?.abort();
      }
      show(view, ranges) {
        this.decorations = Decoration.set(ranges.map((r, i) => (i === 0 ? firstMark : mark).range(r.from, r.to)));
        onCount?.(ranges.length);
        const scan = (this.scanned = (this.scanned ?? 0) + 1);
        this.first = ranges.length ? ranges[0].from : null;
        if (ranges.length) {
          const pos = ranges[0].from;
          // Not inside an update: the view takes no transaction until it ends.
          requestAnimationFrame(() => scan === this.scanned && reveal(view, pos));
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      // The reader took over: their scroll stays where they put it.
      eventHandlers: {
        wheel() {
          this.handled = true;
        },
        touchstart() {
          this.handled = true;
        },
        mousedown() {
          this.handled = true;
        },
        keydown() {
          this.handled = true;
        },
      },
    },
  );
  return [plugin, matchThemeFor(color)];
}
