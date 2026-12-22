// Lays out JSON by its tokens. It never parses a value, so numbers, escapes,
// duplicate keys and key order come through as they were written, and text
// that isn't JSON is laid out as far as it can be read.
//
// Some readers of JSON also take strings in single quotes and backticks, and
// `//`, `/* */` and `#` comments, so those are single pieces too. In broken
// JSON the same characters are only characters, and must not hide the text
// after them. They start a string or comment where a token starts, and only
// when it ends as one does:
//
// - A quote's string ends at the next one that isn't escaped, on the same
//   line for `'`, and with a separator, a comment or the text's end after it.
// - `/*` has its `*/`.
// - `//` and `#` have a line break after them, or no bracket open: a bracket
//   that is open can't be closed by what is in the comment.

import { lineBreak } from "./lines.js";

const TAB = 9, LF = 10, CR = 13, SPACE = 32;
const QUOTE = 34, HASH = 35, APOSTROPHE = 39, STAR = 42, COMMA = 44, SLASH = 47, COLON = 58, BACKSLASH = 92, BACKTICK = 96;
const OPEN_ARRAY = 91, CLOSE_ARRAY = 93, OPEN_OBJECT = 123, CLOSE_OBJECT = 125;

const isSpace = (c) => c === SPACE || c === LF || c === CR || c === TAB;
const isMark = (c) =>
  c === QUOTE || c === COMMA || c === COLON || c === OPEN_ARRAY || c === CLOSE_ARRAY || c === OPEN_OBJECT || c === CLOSE_OBJECT;

// What keeps a page from running JSON as a script. Its reader may cut it off by its length.
const PREFIX = /^\)\]\}'?,?[ \t\r\n]*/;
const prefixOf = (text) => PREFIX.exec(text)?.[0] ?? "";

// The kinds of token, and of whitespace ahead of one.
const OPEN = 1, CLOSE = 2, SEPARATOR = 3, STRING = 4, WORD = 5, LINE_COMMENT = 6, BLOCK_COMMENT = 7;
const NONE = 0, SPACED = 1, BROKEN = 2;

/** Reads the tokens of `text` from `at` to `end`, one with each `next`. */
class Tokens {
  constructor(text, at = 0, end = text.length) {
    this.text = text;
    this.end = end;
    this.at = at; // where the last token ends
    this.from = at; // and where it starts
    this.kind = 0;
    this.space = NONE; // the whitespace ahead of it
    this.depth = 0; // the arrays and objects open after it
    // The next line break and `*/`, as last looked for. Once passed they are
    // looked for again, so a text full of quotes and slashes takes one pass.
    this.lineEnd = -1;
    this.commentEnd = -1;
  }

  /** Reads the next token. False at the end, with `space` what is ahead of that. */
  next() {
    const { text, end } = this;
    let i = this.at;
    let c = 0;
    this.space = NONE;
    for (; i < end && isSpace((c = text.charCodeAt(i))); i++) if (this.space !== BROKEN) this.space = c === LF || c === CR ? BROKEN : SPACED;
    this.from = i;
    this.at = i;
    if (i >= end) return false;

    if (c === OPEN_ARRAY || c === OPEN_OBJECT) {
      this.depth++;
      return this.took(OPEN, i + 1);
    }
    // Outside any array or object, these are only characters.
    if (this.depth > 0) {
      if (c === COMMA || c === COLON) return this.took(SEPARATOR, i + 1);
      if (c === CLOSE_ARRAY || c === CLOSE_OBJECT) {
        this.depth--;
        return this.took(CLOSE, i + 1);
      }
    }
    if (c === QUOTE) {
      const close = this.quoteFrom(i, '"');
      return this.took(STRING, close < 0 ? end : close + 1);
    }
    if (c === APOSTROPHE || c === BACKTICK) {
      const close = this.otherStringEnd(i, c);
      if (close > 0) return this.took(STRING, close);
    } else if (c === HASH || c === SLASH) {
      const next = text.charCodeAt(i + 1);
      if (c === HASH || next === SLASH) {
        const lineEnd = this.lineEndFrom(i);
        if (lineEnd < end || this.depth === 0) return this.took(LINE_COMMENT, lineEnd);
      } else if (next === STAR) {
        const close = this.commentEndFrom(i + 2);
        if (close < end) return this.took(BLOCK_COMMENT, close + 2);
      }
    }
    for (i++; i < end; i++) {
      c = text.charCodeAt(i);
      if (isSpace(c) || isMark(c) || c === HASH) break;
      if (c === SLASH && (text.charCodeAt(i + 1) === SLASH || text.charCodeAt(i + 1) === STAR)) break;
    }
    return this.took(WORD, i);
  }

  took(kind, to) {
    this.kind = kind;
    this.at = to;
    return true;
  }

  /** Where the string whose opening `quote` is at `from` has its closing one, or -1. */
  quoteFrom(from, quote) {
    for (let at = from; ; ) {
      at = this.text.indexOf(quote, at + 1);
      if (at < 0 || at >= this.end) return -1;
      let slashes = 0;
      while (this.text.charCodeAt(at - 1 - slashes) === BACKSLASH) slashes++;
      if (slashes % 2 === 0) return at;
    }
  }

  /** Where the string in single quotes or backticks at `from` ends, or -1 when that is no string. */
  otherStringEnd(from, c) {
    const { text, end } = this;
    const close = this.quoteFrom(from, c === BACKTICK ? "`" : "'");
    if (close < 0) return -1;
    if (c === APOSTROPHE) {
      // A backslash at its end takes a string on to the next line.
      for (let at = this.lineEndFrom(from); at < close; at = this.lineEndFrom(at + 1)) {
        if (text.charCodeAt(at) === LF && text.charCodeAt(at - 1) === CR) continue;
        if (text.charCodeAt(at - 1) !== BACKSLASH) return -1;
      }
    }
    let next = close + 1;
    while (next < end && isSpace(text.charCodeAt(next))) next++;
    return next >= end || ",:]})/#;".includes(text[next]) ? close + 1 : -1;
  }

  /** The first line break from `at`, or the end. */
  lineEndFrom(at) {
    if (this.lineEnd < at) {
      const breaks = /[\r\n]/g;
      breaks.lastIndex = at;
      this.lineEnd = Math.min(breaks.exec(this.text)?.index ?? this.end, this.end);
    }
    return this.lineEnd;
  }

  /** The first `*\/` from `at`, or the end. */
  commentEndFrom(at) {
    if (this.commentEnd < at) {
      const found = this.text.indexOf("*/", at);
      this.commentEnd = found < 0 || found + 2 > this.end ? this.end : found;
    }
    return this.commentEnd;
  }
}

const isComment = (kind) => kind === LINE_COMMENT || kind === BLOCK_COMMENT;

/**
 * Pushes the text from `from` to `end` onto `out`, laid out, and returns how
 * many arrays and objects it left open. Whitespace is written only ahead of a
 * token, so none trails when the text stops short.
 */
function layOut(text, from, end, out) {
  const tokens = new Tokens(text, from, end);
  let before = 0; // the kind of the token before
  let last = 0; // its first character
  while (tokens.next()) {
    const { kind, space, depth } = tokens;
    const start = tokens.from;
    const c = text.charCodeAt(start);
    if (before === LINE_COMMENT) out.push(lineBreak(kind === OPEN ? depth - 1 : depth));
    else if (kind === CLOSE) {
      const empty = before === OPEN && (last === OPEN_ARRAY) === (c === CLOSE_ARRAY);
      if (!empty) out.push(lineBreak(depth));
    } else if (kind === SEPARATOR) {
      // Nothing comes ahead of it.
    } else if (before !== 0) {
      const level = kind === OPEN ? depth - 1 : depth;
      // A comment stays on the line it is on, and so does what comes after it.
      if (isComment(kind) || before === BLOCK_COMMENT) {
        if (space !== NONE) out.push(space === BROKEN ? lineBreak(level) : " ");
      } else if (before === OPEN || (before === SEPARATOR && last === COMMA)) out.push(lineBreak(level));
      else if (before === SEPARATOR) out.push(" ");
      // Nothing but whitespace kept these two apart, so some stays.
      else if (space === BROKEN || (before === CLOSE && kind === OPEN)) out.push(lineBreak(level));
      else if (space === SPACED) out.push(" ");
    }
    out.push(text.slice(start, tokens.at));
    before = kind;
    last = c;
  }
  if (before === LINE_COMMENT && tokens.space === BROKEN) out.push("\n");
  return tokens.depth;
}

export function json(text) {
  const prefix = prefixOf(text);
  const out = [prefix];
  layOut(text, prefix.length, text.length, out);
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

// A name, number or keyword, in any script.
const PLAIN = /^[\w.+$\-\u0080-\uffff]+$/;

/** How `spaceMatters` takes a text: as a body to send, or as a template's reading, by name or by fallback (template.js). */
export const BODY = 0, NAMES = 1, FALLBACKS = 2;

/**
 * Whether the whitespace in `text` could mean something to who reads it as
 * JSON, so that a text to send must keep it. It could with a comment, which
 * its line ends, with a quote that starts no string, and with a value on a
 * line after another, as in NDJSON sent as JSON.
 *
 * In a BODY it also could with anything else that isn't one JSON value, whole
 * or cut short: a length ahead of it, a call around it, a request after it,
 * words with only whitespace between them. In a template a marker can hold
 * the bracket that is missing, so NAMES only counts such words inside a
 * bracket. FALLBACKS doesn't count those either: they may be in the marker.
 */
export function spaceMatters(text, as = BODY) {
  const tokens = new Tokens(text, prefixOf(text).length);
  let before = 0;
  while (tokens.next()) {
    const { kind, from, space, depth } = tokens;
    if (isComment(kind)) return true;
    const outside = depth === (kind === OPEN ? 1 : 0);
    if (kind === WORD) {
      const c = text.charCodeAt(from);
      const next = text.charCodeAt(from + 1);
      if (c === APOSTROPHE || c === BACKTICK || c === HASH || (c === SLASH && (next === SLASH || next === STAR))) return true;
      if ((as === BODY || (as === NAMES && !outside)) && !PLAIN.test(text.slice(from, tokens.at))) return true;
    }
    if (before && (kind === OPEN || kind === STRING || kind === WORD)) {
      if (outside && space === BROKEN) return true;
      if (before !== OPEN && before !== SEPARATOR && (as === BODY || (as === NAMES && !outside && space !== NONE))) return true;
    }
    before = kind;
  }
  return false;
}

/** JSON on one line, without the whitespace that nothing needs. Every token stays as it was written. */
export function compactJson(text) {
  const prefix = prefixOf(text);
  const tokens = new Tokens(text, prefix.length);
  const out = [prefix];
  let before = 0;
  while (tokens.next()) {
    const { kind, space, depth } = tokens;
    if (before === LINE_COMMENT) out.push("\n");
    else if (before && space !== NONE && before !== OPEN && before !== SEPARATOR && kind !== SEPARATOR && kind !== CLOSE) {
      const inside = depth > (kind === OPEN ? 1 : 0);
      out.push(space === BROKEN && !inside ? "\n" : " ");
    }
    out.push(text.slice(tokens.from, tokens.at));
    before = kind;
  }
  return out.join("");
}
