// The indentation the formatters share.
const INDENT = "  ";
// Deeper levels share this one's indentation: without a limit, text that only
// opens brackets grows with the square of its length.
const MAX_INDENT = 100;
const BREAKS = Array.from({ length: MAX_INDENT + 1 }, (_, depth) => `\n${INDENT.repeat(depth)}`);

/** A line break and the indentation of what follows it. */
export const lineBreak = (depth) => BREAKS[depth < MAX_INDENT ? depth : MAX_INDENT];
