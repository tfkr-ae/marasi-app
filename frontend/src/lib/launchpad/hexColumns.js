// Keeps the readable characters of a hex row (hexText in exactText.js)
// together in an editor that wraps: where they don't fit beside the hex, they
// go under it whole.
import { Prec, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";

const chars = Decoration.mark({ class: "cm-hex-chars" });

function charColumns({ state, visibleRanges }, column) {
  const builder = new RangeSetBuilder();
  for (const { from, to } of visibleRanges) {
    for (let line = state.doc.lineAt(from); ; line = state.doc.line(line.number + 1)) {
      if (line.length > column) builder.add(line.from + column, line.to, chars);
      if (line.to >= to) break;
    }
  }
  return builder.finish();
}

/** The extension for rows of up to `perRow` bytes. */
export function hexColumns(perRow) {
  const column = perRow * 3 + 1;
  const plugin = ViewPlugin.define(
    (view) => ({
      decorations: charColumns(view, column),
      update(update) {
        if (update.docChanged || update.viewportChanged) this.decorations = charColumns(update.view, column);
      },
    }),
    { decorations: (value) => value.decorations },
  );
  // Outside the diff's marks, which would otherwise cut it in pieces.
  return [Prec.highest(plugin), EditorView.baseTheme({ ".cm-hex-chars": { display: "inline-block", whiteSpace: "pre" } })];
}
