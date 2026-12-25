// Where a text form error Marasi names by byte column sits in a line,
// for MessageEditor.svelte's error marker. Pure JS, for `node --test`.

const encoder = new TextEncoder();

/**
 * The UTF-16 offset in `lineText` of 1-based UTF-8 byte `column`,
 * kept inside the line.
 */
export function markerOffset(lineText, column) {
  let bytes = 0;
  let index = 0;
  for (const char of lineText) {
    if (bytes >= column - 1) break;
    bytes += encoder.encode(char).length;
    index += char.length;
  }
  return index;
}
