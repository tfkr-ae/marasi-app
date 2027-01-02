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

import { decodeBytes, encodeSafe, growBuffer, MAX_INDENT_BYTES } from "./bytes.js";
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

// Byte classification tables for the UTF-8 byte scanner.
// WORD_STOP: 0 = continues word, 1 = always stops word, 2 = '/' (stops if '//' or '/*').
const WORD_STOP = new Uint8Array(256);
WORD_STOP[TAB] = WORD_STOP[LF] = WORD_STOP[CR] = WORD_STOP[SPACE] = 1;
WORD_STOP[QUOTE] = WORD_STOP[COMMA] = WORD_STOP[COLON] = 1;
WORD_STOP[OPEN_ARRAY] = WORD_STOP[CLOSE_ARRAY] = WORD_STOP[OPEN_OBJECT] = WORD_STOP[CLOSE_OBJECT] = 1;
WORD_STOP[HASH] = 1;
WORD_STOP[SLASH] = 2;

// Characters allowed immediately after a single-quoted or backtick string.
const AFTER_OTHER = new Uint8Array(256);
for (const ch of ",:]})/#;") AFTER_OTHER[ch.charCodeAt(0)] = 1;

// Bytes allowed in PLAIN (/^[\w.+$\-\u0080-\uffff]+$/): ASCII word/number chars or any UTF-8 non-ASCII byte (>= 0x80).
const PLAIN_BYTE = new Uint8Array(256);
for (let c = 48; c <= 57; c++) PLAIN_BYTE[c] = 1; // 0-9
for (let c = 65; c <= 90; c++) PLAIN_BYTE[c] = 1; // A-Z
for (let c = 97; c <= 122; c++) PLAIN_BYTE[c] = 1; // a-z
PLAIN_BYTE[95] = PLAIN_BYTE[46] = PLAIN_BYTE[43] = PLAIN_BYTE[36] = PLAIN_BYTE[45] = 1; // _ . + $ -
PLAIN_BYTE.fill(1, 128, 256);

const isComment = (kind) => kind === LINE_COMMENT || kind === BLOCK_COMMENT;

function prefixLenBytes(src) {
  const n = src.length;
  if (n < 3 || src[0] !== 41 || src[1] !== 93 || src[2] !== 125) return 0; // )]}
  let i = 3;
  if (i < n && src[i] === 39) i++; // '
  if (i < n && src[i] === 44) i++; // ,
  while (i < n) {
    const c = src[i];
    if (c === SPACE || c === TAB || c === LF || c === CR) i++;
    else break;
  }
  return i;
}

function quoteFromBytes(src, from, end, quote) {
  for (let at = from + 1; ; ) {
    at = src.indexOf(quote, at);
    if (at < 0 || at >= end) return -1;
    let slashes = 0;
    while (at - 1 - slashes > from && src[at - 1 - slashes] === BACKSLASH) slashes++;
    if ((slashes & 1) === 0) return at;
    at++;
  }
}

function findLineEndBytes(src, at, end) {
  const lf = src.indexOf(LF, at);
  const cr = src.indexOf(CR, at);
  let found = end;
  if (lf >= 0 && lf < found) found = lf;
  if (cr >= 0 && cr < found) found = cr;
  return found;
}

function findCommentEndBytes(src, at, end) {
  let p = at;
  while (p + 1 < end) {
    p = src.indexOf(STAR, p);
    if (p < 0 || p + 1 >= end) return end;
    if (src[p + 1] === SLASH) return p;
    p++;
  }
  return end;
}

// Bytes that end or escape inside a double-quoted string: '"' (34) and '\\' (92).
const STR_SPECIAL = new Uint8Array(256);
STR_SPECIAL[QUOTE] = 1;
STR_SPECIAL[BACKSLASH] = 2;

// Pre-built flat indent buffer: 100 levels of 2 spaces prefixed with '\n' (201 bytes).
// Copying via 32-bit stores or small inline loop avoids repeated branches.
function writeIndent(out, w, d) {
  const n = (d < MAX_INDENT_BYTES ? d : MAX_INDENT_BYTES) << 1;
  out[w++] = LF;
  let end = w + n;
  while (w < end) {
    out[w] = SPACE;
    out[w + 1] = SPACE;
    w += 2;
  }
  return w;
}

/**
 * Single-pass byte-buffer JSON layout from `src[from..end)` into `state.out` at `state.w`.
 * Writes indentation and token bytes directly with zero intermediate substring allocations.
 */
function layOutBytes(src, from, end, state) {
  let out = state.out;
  let cap = out.length;
  let w = state.w;
  let i = from;
  let depth = 0;
  let before = 0;
  let last = 0;
  let space = NONE;
  let lineEnd = -1;
  let commentEnd = -1;

  for (;;) {
    space = NONE;
    if (i >= end) break;
    let c = src[i];
    if (c <= SPACE) {
      while (i < end) {
        c = src[i];
        if (c === SPACE || c === TAB) {
          if (space === NONE) space = SPACED;
          i++;
        } else if (c === LF || c === CR) {
          space = BROKEN;
          i++;
        } else {
          break;
        }
      }
      if (i >= end) break;
    }

    if (w + 256 > cap) {
      out = growBuffer(out, w, w + 256);
      cap = out.length;
    }

    // Fast path for the most frequent JSON tokens when not preceded by a comment.
    if (before < LINE_COMMENT) {
      if (depth > 0 && (c === COMMA || c === COLON)) {
        out[w++] = c;
        i++;
        before = SEPARATOR;
        last = c;
        continue;
      }
      if (c === QUOTE) {
        if (before !== 0) {
          if (before === OPEN || (before === SEPARATOR && last === COMMA)) {
            w = writeIndent(out, w, depth);
          } else if (before === SEPARATOR) {
            out[w++] = SPACE;
          } else if (space === BROKEN) {
            w = writeIndent(out, w, depth);
          } else if (space === SPACED) {
            out[w++] = SPACE;
          }
        }
        out[w++] = QUOTE;
        i++;
        for (;;) {
          const room = cap - w - 2;
          const stop = i + room < end ? i + room : end;
          let closed = false;
          while (i < stop) {
            const b = src[i++];
            out[w++] = b;
            const sp = STR_SPECIAL[b];
            if (sp !== 0) {
              if (sp === 1) {
                closed = true;
                break;
              }
              if (i < end) out[w++] = src[i++];
            }
          }
          if (closed || i >= end) break;
          out = growBuffer(out, w, cap + 8192);
          cap = out.length;
        }
        before = STRING;
        last = QUOTE;
        continue;
      }
      if (c === OPEN_ARRAY || c === OPEN_OBJECT) {
        if (before !== 0) {
          if (before === OPEN || (before === SEPARATOR && last === COMMA)) {
            w = writeIndent(out, w, depth);
          } else if (before === SEPARATOR) {
            out[w++] = SPACE;
          } else if (space === BROKEN || before === CLOSE) {
            w = writeIndent(out, w, depth);
          } else if (space === SPACED) {
            out[w++] = SPACE;
          }
        }
        depth++;
        out[w++] = c;
        i++;
        before = OPEN;
        last = c;
        continue;
      }
      if (depth > 0 && (c === CLOSE_ARRAY || c === CLOSE_OBJECT)) {
        depth--;
        if (!(before === OPEN && (last === OPEN_ARRAY) === (c === CLOSE_ARRAY))) {
          w = writeIndent(out, w, depth);
        }
        out[w++] = c;
        i++;
        before = CLOSE;
        last = c;
        continue;
      }
      // Fast path for plain words (numbers, true, false, null) not starting with quote/comment markers.
      if (c !== APOSTROPHE && c !== BACKTICK && c !== HASH && c !== SLASH) {
        if (before !== 0) {
          if (before === OPEN || (before === SEPARATOR && last === COMMA)) {
            w = writeIndent(out, w, depth);
          } else if (before === SEPARATOR) {
            out[w++] = SPACE;
          } else if (space === BROKEN) {
            w = writeIndent(out, w, depth);
          } else if (space === SPACED) {
            out[w++] = SPACE;
          }
        }
        out[w++] = c;
        i++;
        for (;;) {
          const room = cap - w - 1;
          const stop = i + room < end ? i + room : end;
          let stopped = false;
          while (i < stop) {
            const b = src[i];
            const st = WORD_STOP[b];
            if (st !== 0) {
              if (st === 1 || (i + 1 < end && (src[i + 1] === SLASH || src[i + 1] === STAR))) {
                stopped = true;
                break;
              }
            }
            out[w++] = b;
            i++;
          }
          if (stopped || i >= end) break;
          out = growBuffer(out, w, cap + 8192);
          cap = out.length;
        }
        before = WORD;
        last = c;
        continue;
      }
    }

    // General path: after a comment, or token starts with `'`, `` ` ``, `#`, `/`, or unmatched closer at depth 0.
    let kind;
    let tokEnd = 0;
    if (c === OPEN_ARRAY || c === OPEN_OBJECT) {
      depth++;
      kind = OPEN;
      tokEnd = i + 1;
    } else if (depth > 0 && (c === COMMA || c === COLON)) {
      kind = SEPARATOR;
      tokEnd = i + 1;
    } else if (depth > 0 && (c === CLOSE_ARRAY || c === CLOSE_OBJECT)) {
      depth--;
      kind = CLOSE;
      tokEnd = i + 1;
    } else if (c === QUOTE) {
      kind = STRING;
    } else if (c === APOSTROPHE || c === BACKTICK) {
      const close = quoteFromBytes(src, i, end, c);
      let ok = close > 0;
      if (ok && c === APOSTROPHE) {
        if (lineEnd < i) lineEnd = findLineEndBytes(src, i, end);
        for (let at = lineEnd; at < close; ) {
          if (src[at] === LF && src[at - 1] === CR) {
            // CRLF
          } else if (src[at - 1] !== BACKSLASH) {
            ok = false;
            break;
          }
          if (lineEnd < at + 1) lineEnd = findLineEndBytes(src, at + 1, end);
          at = lineEnd;
        }
      }
      if (ok) {
        let next = close + 1;
        while (next < end) {
          const nc = src[next];
          if (nc === SPACE || nc === TAB || nc === LF || nc === CR) next++;
          else break;
        }
        if (next >= end || AFTER_OTHER[src[next]]) {
          kind = STRING;
          tokEnd = close + 1;
        } else {
          kind = WORD;
        }
      } else {
        kind = WORD;
      }
    } else if (c === HASH || c === SLASH) {
      const next = i + 1 < end ? src[i + 1] : 0;
      if (c === HASH || next === SLASH) {
        if (lineEnd < i) lineEnd = findLineEndBytes(src, i, end);
        if (lineEnd < end || depth === 0) {
          kind = LINE_COMMENT;
          tokEnd = lineEnd;
        } else {
          kind = WORD;
        }
      } else if (next === STAR) {
        if (commentEnd < i + 2) commentEnd = findCommentEndBytes(src, i + 2, end);
        if (commentEnd < end) {
          kind = BLOCK_COMMENT;
          tokEnd = commentEnd + 2;
        } else {
          kind = WORD;
        }
      } else {
        kind = WORD;
      }
    } else {
      kind = WORD;
    }

    if (before === LINE_COMMENT) {
      w = writeIndent(out, w, kind === OPEN ? depth - 1 : depth);
    } else if (kind === CLOSE) {
      const empty = before === OPEN && (last === OPEN_ARRAY) === (c === CLOSE_ARRAY);
      if (!empty) w = writeIndent(out, w, depth);
    } else if (kind !== SEPARATOR && before !== 0) {
      const level = kind === OPEN ? depth - 1 : depth;
      if (isComment(kind) || before === BLOCK_COMMENT) {
        if (space === BROKEN) w = writeIndent(out, w, level);
        else if (space === SPACED) out[w++] = SPACE;
      } else if (before === OPEN || (before === SEPARATOR && last === COMMA)) {
        w = writeIndent(out, w, level);
      } else if (before === SEPARATOR) {
        out[w++] = SPACE;
      } else if (space === BROKEN || (before === CLOSE && kind === OPEN)) {
        w = writeIndent(out, w, level);
      } else if (space === SPACED) {
        out[w++] = SPACE;
      }
    }

    if (tokEnd !== 0) {
      const len = tokEnd - i;
      if (len === 1) {
        out[w++] = c;
      } else {
        if (w + len > cap) {
          out = growBuffer(out, w, w + len);
          cap = out.length;
        }
        if (len <= 32) {
          for (let p = i; p < tokEnd; p++) out[w++] = src[p];
        } else {
          out.set(src.subarray(i, tokEnd), w);
          w += len;
        }
      }
      i = tokEnd;
    } else if (kind === STRING) {
      out[w++] = QUOTE;
      i++;
      for (;;) {
        const room = cap - w - 2;
        const stop = i + room < end ? i + room : end;
        let closed = false;
        while (i < stop) {
          const b = src[i++];
          out[w++] = b;
          const sp = STR_SPECIAL[b];
          if (sp !== 0) {
            if (sp === 1) {
              closed = true;
              break;
            }
            if (i < end) out[w++] = src[i++];
          }
        }
        if (closed || i >= end) break;
        out = growBuffer(out, w, cap + 8192);
        cap = out.length;
      }
    } else {
      out[w++] = c;
      i++;
      for (;;) {
        const room = cap - w - 1;
        const stop = i + room < end ? i + room : end;
        let stopped = false;
        while (i < stop) {
          const b = src[i];
          const st = WORD_STOP[b];
          if (st !== 0 && (st === 1 || (i + 1 < end && (src[i + 1] === SLASH || src[i + 1] === STAR)))) {
            stopped = true;
            break;
          }
          out[w++] = b;
          i++;
        }
        if (stopped || i >= end) break;
        out = growBuffer(out, w, cap + 8192);
        cap = out.length;
      }
    }

    before = kind;
    last = c;
  }

  if (before === LINE_COMMENT && space === BROKEN) {
    if (w >= cap) {
      out = growBuffer(out, w, w + 1);
      cap = out.length;
    }
    out[w++] = LF;
  }
  state.out = out;
  state.w = w;
  return depth;
}

/** Reads the tokens of `text` from `at` to `end`, one with each `next`. (UTF-16 fallback for unpaired surrogates.) */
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

/** Byte-buffer JSON layout: formats UTF-8 `src` into `{ out, length }` with zero intermediate string decoding. */
export function jsonToBytes(src) {
  const pLen = prefixLenBytes(src);
  const initCap = Math.max(256, (src.length * 7) >> 2);
  const state = { out: new Uint8Array(initCap), w: pLen };
  if (pLen > 0) state.out.set(src.subarray(0, pLen), 0);
  layOutBytes(src, pLen, src.length, state);
  return { out: state.out, length: state.w };
}

export function json(text) {
  if (!text) return "";
  if (text.length >= 512) {
    const src = encodeSafe(text);
    if (src) {
      const { out, length } = jsonToBytes(src);
      return decodeBytes(out, length);
    }
  }
  const prefix = prefixOf(text);
  const out = [prefix];
  layOut(text, prefix.length, text.length, out);
  return out.join("");
}

/** JSON of one record a line. A record cut short ends with its line, so the next one still starts at the margin. */
export function ndjson(text) {
  if (!text) return "";
  const src = encodeSafe(text);
  if (src) {
    const n = src.length;
    const initCap = Math.max(256, (n * 7) >> 2);
    const state = { out: new Uint8Array(initCap), w: 0 };
    let i = 0;
    let first = true;
    while (i < n) {
      while (i < n && (src[i] === LF || src[i] === CR)) i++;
      if (i >= n) break;
      const lineStart = i;
      const lineEnd = findLineEndBytes(src, i, n);
      i = lineEnd;
      // Skip lines containing only spaces and tabs.
      let p = lineStart;
      while (p < lineEnd && (src[p] === SPACE || src[p] === TAB)) p++;
      if (p >= lineEnd) continue;
      if (!first) {
        if (state.w >= state.out.length) state.out = growBuffer(state.out, state.w, state.w + 1);
        state.out[state.w++] = LF;
      }
      const open = layOutBytes(src, lineStart, lineEnd, state);
      if (first && open > 0) return json(text);
      first = false;
    }
    return decodeBytes(state.out, state.w);
  }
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

function spaceMattersBytes(src, as) {
  const end = src.length;
  let i = prefixLenBytes(src);
  let depth = 0;
  let before = 0;
  let lineEnd = -1;
  let commentEnd = -1;

  for (;;) {
    let space = NONE;
    let c = 0;
    while (i < end) {
      c = src[i];
      if (c === SPACE || c === TAB) {
        if (space === NONE) space = SPACED;
        i++;
      } else if (c === LF || c === CR) {
        space = BROKEN;
        i++;
      } else {
        break;
      }
    }
    if (i >= end) return false;

    const from = i;
    let kind;
    if (c === OPEN_ARRAY || c === OPEN_OBJECT) {
      depth++;
      kind = OPEN;
      i++;
    } else if (depth > 0 && (c === COMMA || c === COLON)) {
      kind = SEPARATOR;
      i++;
    } else if (depth > 0 && (c === CLOSE_ARRAY || c === CLOSE_OBJECT)) {
      depth--;
      kind = CLOSE;
      i++;
    } else if (c === QUOTE) {
      kind = STRING;
      i++;
      while (i < end) {
        const b = src[i++];
        if (b === QUOTE) break;
        if (b === BACKSLASH && i < end) i++;
      }
    } else if (c === APOSTROPHE || c === BACKTICK) {
      const close = quoteFromBytes(src, i, end, c);
      let ok = close > 0;
      if (ok && c === APOSTROPHE) {
        if (lineEnd < i) lineEnd = findLineEndBytes(src, i, end);
        for (let at = lineEnd; at < close; ) {
          if (src[at] === LF && src[at - 1] === CR) {
            // CRLF
          } else if (src[at - 1] !== BACKSLASH) {
            ok = false;
            break;
          }
          if (lineEnd < at + 1) lineEnd = findLineEndBytes(src, at + 1, end);
          at = lineEnd;
        }
      }
      if (ok) {
        let next = close + 1;
        while (next < end && (src[next] === SPACE || src[next] === TAB || src[next] === LF || src[next] === CR)) next++;
        if (next >= end || AFTER_OTHER[src[next]]) {
          kind = STRING;
          i = close + 1;
        } else {
          return true; // unclosed/invalid quote starts WORD with quote char
        }
      } else {
        return true; // unclosed quote starts WORD with quote char
      }
    } else if (c === HASH || c === SLASH) {
      const next = i + 1 < end ? src[i + 1] : 0;
      if (c === HASH || next === SLASH || next === STAR) return true; // either comment or WORD starting with # / // /*
      kind = WORD;
      i++;
      while (i < end) {
        const b = src[i];
        const st = WORD_STOP[b];
        if (st !== 0 && (st === 1 || (i + 1 < end && (src[i + 1] === SLASH || src[i + 1] === STAR)))) break;
        i++;
      }
    } else {
      kind = WORD;
      i++;
      while (i < end) {
        const b = src[i];
        const st = WORD_STOP[b];
        if (st !== 0 && (st === 1 || (i + 1 < end && (src[i + 1] === SLASH || src[i + 1] === STAR)))) break;
        i++;
      }
    }

    const outside = depth === (kind === OPEN ? 1 : 0);
    if (kind === WORD) {
      if (as === BODY || (as === NAMES && !outside)) {
        for (let k = from; k < i; k++) if (!PLAIN_BYTE[src[k]]) return true;
      }
    }
    if (before && (kind === OPEN || kind === STRING || kind === WORD)) {
      if (outside && space === BROKEN) return true;
      if (before !== OPEN && before !== SEPARATOR && (as === BODY || (as === NAMES && !outside && space !== NONE))) return true;
    }
    before = kind;
  }
}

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
  if (!text) return false;
  const src = encodeSafe(text);
  if (src) return spaceMattersBytes(src, as);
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
  if (!text) return "";
  const src = encodeSafe(text);
  if (src) {
    const end = src.length;
    const pLen = prefixLenBytes(src);
    let out = new Uint8Array(end);
    let w = pLen;
    if (pLen > 0) out.set(src.subarray(0, pLen), 0);
    let i = pLen;
    let depth = 0;
    let before = 0;
    let lineEnd = -1;
    let commentEnd = -1;

    for (;;) {
      if (i >= end) break;
      let c = src[i];
      let space = NONE;
      if (c <= SPACE) {
        while (i < end) {
          c = src[i];
          if (c === SPACE || c === TAB) {
            if (space === NONE) space = SPACED;
            i++;
          } else if (c === LF || c === CR) {
            space = BROKEN;
            i++;
          } else {
            break;
          }
        }
        if (i >= end) break;
      }

      if (before < LINE_COMMENT) {
        if (depth > 0 && (c === COMMA || c === COLON)) {
          out[w++] = c;
          i++;
          before = SEPARATOR;
          continue;
        }
        if (c === QUOTE) {
          if (before && space !== NONE && before !== OPEN && before !== SEPARATOR) {
            out[w++] = space === BROKEN && depth === 0 ? LF : SPACE;
          }
          out[w++] = QUOTE;
          i++;
          while (i < end) {
            const b = src[i++];
            out[w++] = b;
            const sp = STR_SPECIAL[b];
            if (sp !== 0) {
              if (sp === 1) break;
              if (i < end) out[w++] = src[i++];
            }
          }
          before = STRING;
          continue;
        }
        if (c === OPEN_ARRAY || c === OPEN_OBJECT) {
          if (before && space !== NONE && before !== OPEN && before !== SEPARATOR) {
            out[w++] = space === BROKEN && depth === 0 ? LF : SPACE;
          }
          depth++;
          out[w++] = c;
          i++;
          before = OPEN;
          continue;
        }
        if (depth > 0 && (c === CLOSE_ARRAY || c === CLOSE_OBJECT)) {
          depth--;
          out[w++] = c;
          i++;
          before = CLOSE;
          continue;
        }
      }

      let kind;
      let tokEnd = 0;
      if (c === OPEN_ARRAY || c === OPEN_OBJECT) {
        depth++;
        kind = OPEN;
        tokEnd = i + 1;
      } else if (depth > 0 && (c === COMMA || c === COLON)) {
        kind = SEPARATOR;
        tokEnd = i + 1;
      } else if (depth > 0 && (c === CLOSE_ARRAY || c === CLOSE_OBJECT)) {
        depth--;
        kind = CLOSE;
        tokEnd = i + 1;
      } else if (c === QUOTE) {
        kind = STRING;
      } else if (c === APOSTROPHE || c === BACKTICK) {
        const close = quoteFromBytes(src, i, end, c);
        let ok = close > 0;
        if (ok && c === APOSTROPHE) {
          if (lineEnd < i) lineEnd = findLineEndBytes(src, i, end);
          for (let at = lineEnd; at < close; ) {
            if (src[at] === LF && src[at - 1] === CR) {
              // CRLF
            } else if (src[at - 1] !== BACKSLASH) {
              ok = false;
              break;
            }
            if (lineEnd < at + 1) lineEnd = findLineEndBytes(src, at + 1, end);
            at = lineEnd;
          }
        }
        if (ok) {
          let next = close + 1;
          while (next < end && (src[next] === SPACE || src[next] === TAB || src[next] === LF || src[next] === CR)) next++;
          if (next >= end || AFTER_OTHER[src[next]]) {
            kind = STRING;
            tokEnd = close + 1;
          } else {
            kind = WORD;
          }
        } else {
          kind = WORD;
        }
      } else if (c === HASH || c === SLASH) {
        const next = i + 1 < end ? src[i + 1] : 0;
        if (c === HASH || next === SLASH) {
          if (lineEnd < i) lineEnd = findLineEndBytes(src, i, end);
          if (lineEnd < end || depth === 0) {
            kind = LINE_COMMENT;
            tokEnd = lineEnd;
          } else {
            kind = WORD;
          }
        } else if (next === STAR) {
          if (commentEnd < i + 2) commentEnd = findCommentEndBytes(src, i + 2, end);
          if (commentEnd < end) {
            kind = BLOCK_COMMENT;
            tokEnd = commentEnd + 2;
          } else {
            kind = WORD;
          }
        } else {
          kind = WORD;
        }
      } else {
        kind = WORD;
      }

      if (before === LINE_COMMENT) {
        out[w++] = LF;
      } else if (before && space !== NONE && before !== OPEN && before !== SEPARATOR && kind !== SEPARATOR && kind !== CLOSE) {
        const inside = depth > (kind === OPEN ? 1 : 0);
        out[w++] = space === BROKEN && !inside ? LF : SPACE;
      }

      if (tokEnd !== 0) {
        const len = tokEnd - i;
        if (len === 1) {
          out[w++] = c;
        } else if (len <= 32) {
          for (let p = i; p < tokEnd; p++) out[w++] = src[p];
        } else {
          out.set(src.subarray(i, tokEnd), w);
          w += len;
        }
        i = tokEnd;
      } else if (kind === STRING) {
        out[w++] = QUOTE;
        i++;
        while (i < end) {
          const b = src[i++];
          out[w++] = b;
          if (b === QUOTE) break;
          if (b === BACKSLASH && i < end) out[w++] = src[i++];
        }
      } else {
        out[w++] = c;
        i++;
        while (i < end) {
          const b = src[i];
          const st = WORD_STOP[b];
          if (st !== 0 && (st === 1 || (i + 1 < end && (src[i + 1] === SLASH || src[i + 1] === STAR)))) break;
          out[w++] = b;
          i++;
        }
      }
      before = kind;
    }
    return decodeBytes(out, w);
  }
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
