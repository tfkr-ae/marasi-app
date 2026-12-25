// The whitespace and indentation the formatters share.

/**
 * Whether character code `c` is ASCII whitespace, all that Prettify may add or
 * remove. What a format itself takes as whitespace is narrower, or wider, and
 * each scanner has its own.
 */
export const isSpace = (c) => c === 32 || (c >= 9 && c <= 13);

const INDENT = "  ";
// Deeper levels share this one's indentation: without a limit, text that only
// opens brackets grows with the square of its length.
const MAX_INDENT = 100;
const BREAKS = Array.from({ length: MAX_INDENT + 1 }, (_, depth) => `\n${INDENT.repeat(depth)}`);

/** A line break and the indentation of what follows it. */
export const lineBreak = (depth) => BREAKS[depth < MAX_INDENT ? depth : MAX_INDENT];

/** How many line breaks a run of whitespace has. */
export const countBreaks = (space) => space.match(/\r\n?|\n/g)?.length ?? 0;

/** Where the first `mark` from `i` ends; the end of the text when there is none. */
export function past(text, mark, i) {
  const at = text.indexOf(mark, i);
  return at < 0 ? text.length : at + mark.length;
}
