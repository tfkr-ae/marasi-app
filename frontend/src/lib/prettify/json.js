// Lays out JSON by its tokens. It never parses a value, so numbers, escapes,
// duplicate keys and key order come through as they were written, and text
// that isn't JSON is laid out as far as it can be read.

const INDENT = "  ";
// Deeper levels share this one's indentation: without a limit, text that only
// opens arrays grows with the square of its length.
const MAX_INDENT = 100;
const BREAKS = Array.from({ length: MAX_INDENT + 1 }, (_, depth) => `\n${INDENT.repeat(depth)}`);
const lineBreak = (depth) => BREAKS[depth < MAX_INDENT ? depth : MAX_INDENT];

const TAB = 9, LF = 10, CR = 13, SPACE = 32;
const QUOTE = 34, COMMA = 44, COLON = 58, BACKSLASH = 92;
const OPEN_ARRAY = 91, CLOSE_ARRAY = 93, OPEN_OBJECT = 123, CLOSE_OBJECT = 125;

const isSpace = (c) => c === SPACE || c === LF || c === CR || c === TAB;
const isMark = (c) =>
  c === QUOTE || c === COMMA || c === COLON || c === OPEN_ARRAY || c === CLOSE_ARRAY || c === OPEN_OBJECT || c === CLOSE_OBJECT;

/** Where the string whose opening quote is at `from` ends, past its closing quote; `end` when it has none. */
function stringEnd(text, from, end) {
  let quote = from;
  for (;;) {
    quote = text.indexOf('"', quote + 1);
    if (quote < 0 || quote >= end) return end;
    let slashes = 0;
    while (text.charCodeAt(quote - 1 - slashes) === BACKSLASH) slashes++;
    if (slashes % 2 === 0) return quote + 1;
  }
}

// What came before a token, which decides the whitespace between them.
const START = 0, OPENED = 1, AFTER_COMMA = 2, AFTER_COLON = 3, CLOSED = 4, OTHER = 5;

/**
 * Pushes the text from `from` to `end` onto `out`, laid out, and returns how
 * many arrays and objects it left open. Whitespace is written only ahead of a
 * token, so none trails when the text stops short.
 */
function layOut(text, from, end, out) {
  let depth = 0;
  let before = START;
  let i = from;
  while (i < end) {
    let spaced = false;
    let newline = false;
    let c = text.charCodeAt(i);
    while (isSpace(c)) {
      spaced = true;
      if (c === LF || c === CR) newline = true;
      if (++i >= end) return depth;
      c = text.charCodeAt(i);
    }

    // Outside any array or object, these are only characters (`)]}',`).
    if (depth > 0) {
      if (c === COMMA || c === COLON) {
        out.push(c === COMMA ? "," : ":");
        before = c === COMMA ? AFTER_COMMA : AFTER_COLON;
        i++;
        continue;
      }
      if (c === CLOSE_ARRAY || c === CLOSE_OBJECT) {
        depth--;
        out.push(lineBreak(depth), c === CLOSE_ARRAY ? "]" : "}");
        before = CLOSED;
        i++;
        continue;
      }
    }

    const opens = c === OPEN_ARRAY || c === OPEN_OBJECT;
    if (before === OPENED || before === AFTER_COMMA) out.push(lineBreak(depth));
    else if (before === AFTER_COLON) out.push(" ");
    else if (before !== START) {
      // Nothing but whitespace kept these two apart, so some stays.
      if (newline || (before === CLOSED && opens)) out.push(lineBreak(depth));
      else if (spaced) out.push(" ");
    }

    if (opens) {
      const closer = c === OPEN_ARRAY ? CLOSE_ARRAY : CLOSE_OBJECT;
      let next = i + 1;
      while (next < end && isSpace(text.charCodeAt(next))) next++;
      if (next < end && text.charCodeAt(next) === closer) {
        out.push(c === OPEN_ARRAY ? "[]" : "{}");
        before = CLOSED;
        i = next + 1;
      } else {
        out.push(c === OPEN_ARRAY ? "[" : "{");
        before = OPENED;
        depth++;
        i++;
      }
      continue;
    }

    const start = i;
    if (c === QUOTE) i = stringEnd(text, i, end);
    else {
      i++;
      while (i < end && !isSpace((c = text.charCodeAt(i))) && !isMark(c)) i++;
    }
    out.push(text.slice(start, i));
    before = OTHER;
  }
  return depth;
}

export function json(text) {
  const out = [];
  layOut(text, 0, text.length, out);
  return out.join("");
}

/** JSON of one record a line. A record cut short ends with its line, so the next one still starts at the margin. */
export function ndjson(text) {
  const out = [];
  const line = /[^\r\n]+/g;
  for (let match; (match = line.exec(text)); ) {
    if (!/[^ \t]/.test(match[0])) continue;
    const first = out.length === 0;
    if (!first) out.push("\n");
    const open = layOut(text, match.index, line.lastIndex, out);
    // The first record goes on past its line: these aren't one a line.
    if (first && open > 0) return json(text);
  }
  return out.join("");
}
