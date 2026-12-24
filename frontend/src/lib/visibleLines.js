/** Each line on show in a CodeMirror `view`, once: two of its visible ranges can share one. */
export function* visibleLines({ state, visibleRanges }) {
  let done = -1;
  for (const { from, to } of visibleRanges) {
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      if (line.from > done) yield line;
      done = line.from;
      pos = line.to + 1;
    }
  }
}
