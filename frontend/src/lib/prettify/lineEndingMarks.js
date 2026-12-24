// Shows each line's own ending in an editor whose text is sent as its exact
// bytes (a Launchpad draft in Raw): \r\n, \n or \r after the line. A click on
// one changes it to the next (cycleEnding in lineEndings.js), as an edit.
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import { visibleLines } from "../visibleLines.js";
import { cycleEnding, endingOf, endingsIn } from "./lineEndings.js";

const SHOWN = { "\r\n": "\\r\\n", "\n": "\\n", "\r": "\\r" };

class EndingMark extends WidgetType {
  constructor(ending) {
    super();
    this.ending = ending;
  }
  eq(other) {
    return other.ending === this.ending;
  }
  toDOM(view) {
    const mark = document.createElement("span");
    mark.className = `cm-line-ending${this.ending === "\r\n" ? "" : " cm-line-ending-odd"}`;
    mark.textContent = SHOWN[this.ending];
    mark.title = "Change this line ending";
    // The cursor and the focus stay where they are.
    mark.addEventListener("mousedown", (event) => event.preventDefault());
    mark.addEventListener("click", () => {
      if (view.state.readOnly) return;
      const change = cycleEnding(view.state, view.state.doc.lineAt(view.posAtDOM(mark)).number);
      if (change) view.dispatch(change);
    });
    return mark;
  }
  ignoreEvent() {
    return true;
  }
}
const MARKS = Object.fromEntries(
  Object.keys(SHOWN).map((ending) => [ending, Decoration.widget({ widget: new EndingMark(ending), side: 1 })]),
);

function marksIn(view) {
  const marks = [];
  for (const line of visibleLines(view)) {
    const ending = endingOf(view.state, line.number);
    if (ending) marks.push(MARKS[ending].range(line.to));
  }
  return Decoration.set(marks);
}

const plugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.marks = marksIn(view);
    }
    update(update) {
      if (update.docChanged || update.viewportChanged || endingsIn(update.startState) !== endingsIn(update.state)) this.marks = marksIn(update.view);
    }
  },
  { decorations: ({ marks }) => marks },
);

/** The extension, beside `lineEndings` (EditableText.svelte has it). */
export const lineEndingMarks = [
  plugin,
  EditorView.baseTheme({
    ".cm-line-ending": { opacity: "0.4", cursor: "pointer", padding: "0 2px", userSelect: "none", fontSize: "0.9em" },
    ".cm-line-ending:hover": { opacity: "1" },
    ".cm-line-ending-odd": { opacity: "1", color: "rgb(var(--color-primary-500))" },
  }),
];
