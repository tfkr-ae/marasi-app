// Parses an editor's shown text for highlighting in short slices. CodeMirror
// parses in the background itself, but only from half a second after a text
// loads and for up to 100 ms at a time, and those slices freeze the page
// (over 50 ms for minified JavaScript). This does the same work first, a few
// ms at a time, so CodeMirror finds it done and the colours come sooner too.
import { ensureSyntaxTree, forceParsing, language, syntaxTreeAvailable } from "@codemirror/language";
import { ViewPlugin } from "@codemirror/view";
import { nextTask } from "./nextTask.js";

/** Milliseconds a slice may take. */
const SLICE_MS = 10;
/** Characters parsed past the shown text, as CodeMirror does. */
const AHEAD = 100_000;
/** Milliseconds of parsing for one text or scroll; CodeMirror does the rest. */
const BUDGET_MS = 1000;

/** Parses what `view` shows and what follows it, a slice in each task, until done or `signal` aborts. */
export async function parseShown(view, { slice = SLICE_MS, signal } = {}) {
  if (!view.state.facet(language)) return;
  for (let spent = 0; spent < BUDGET_MS; spent += slice) {
    await nextTask();
    if (signal?.aborted) return;
    const upto = Math.min(view.viewport.to + AHEAD, view.state.doc.length);
    // A slice can finish the tree and still report that it ran out of time, so
    // both ways of being done put the tree into the editor's state.
    if (syntaxTreeAvailable(view.state, upto) || ensureSyntaxTree(view.state, upto, slice)) return void forceParsing(view, upto, 0);
  }
}

/** The extension that runs parseShown for each new text, language and scroll, once the text is drawn. */
export const shortParses = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.start(view);
    }
    update({ view, docChanged, viewportChanged, startState, state }) {
      if (docChanged || viewportChanged || startState.facet(language) !== state.facet(language)) this.start(view);
    }
    start(view) {
      this.destroy();
      const { signal } = (this.controller = new AbortController());
      requestAnimationFrame(() => parseShown(view, { signal }));
    }
    destroy() {
      this.controller?.abort();
    }
  },
);
