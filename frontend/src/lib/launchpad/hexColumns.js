// Keeps the readable characters of a hex row (hexText in exactText.js)
// together in an editor that wraps: where they don't fit beside the hex, they
// go under it whole.
import { Prec, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import { visibleLines } from "../visibleLines.js";

const chars = Decoration.mark({ class: "cm-hex-chars" });

function charColumns(view, column) {
  const builder = new RangeSetBuilder();
  for (const line of visibleLines(view)) {
    if (line.length > column) builder.add(line.from + column, line.to, chars);
  }
  return builder.finish();
}

/** The extension for rows of up to `perRow` bytes. */
export function hexColumns(perRow) {
  // From the last byte's end: the gap goes under with them, as spaces take
  // room in an editor that wraps and would push that byte down.
  const column = perRow * 3 - 1;
  const plugin = ViewPlugin.define(
    (view) => ({
      decorations: charColumns(view, column),
      update(update) {
        if (update.docChanged || update.viewportChanged) this.decorations = charColumns(update.view, column);
      },
    }),
    { decorations: (value) => value.decorations },
  );
  // Lowest, so outside the diff's marks, which would otherwise cut it in pieces.
  return [Prec.lowest(plugin), EditorView.baseTheme({ ".cm-hex-chars": { display: "inline-block", whiteSpace: "pre" } })];
}
