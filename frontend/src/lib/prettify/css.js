// Lays out CSS by its tokens (css-syntax-3). Whitespace can be a combinator
// or part of a value, so where there was some there still is, and it is only
// added where CSS ignores it: around braces and semicolons, in a selector
// around its combinators and after its commas, and in a declaration after its
// colon and commas and ahead of `!important`. Which of the two a statement is
// shows only at its end, so those places are filled in there, and not at all
// in one that is cut short. An at-rule's prelude, a selector's brackets and
// a custom property's value, which scripts can read, stay as they are.
import { decodeBytes, encodeSafe, growBuffer, MAX_INDENT_BYTES } from "./bytes.js";
import { lineBreak, past } from "./lines.js";

const isLineEnd = (c) => c === 10 || c === 12 || c === 13;
const isSpace = (c) => c === 32 || c === 9 || isLineEnd(c);

// The whitespace after a hexadecimal escape belongs to it.
const NAME = /[#@]?(?:[-\w\0\u0080-\uffff]|\\(?:[0-9a-fA-F]{1,6}(?:\r\n|[ \t\n\r\f])?|[^\n\r\f0-9a-fA-F]))+/y;
const ESCAPE = /\\(?:([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?|([^]))/g;
const IN_STRING = /[0-9a-fA-F]{1,6}(?:\r\n|[ \t\n\r\f])?|\r\n|[^]/y;
const OPEN_ESCAPE = /(?:^|[^\\])(?:\\\\)*\\[0-9a-fA-F]{1,6}$/;
const PROPERTY = /^-?(?:[a-zA-Z_]|\\[^])[\x01-\x7f]*$/;
const OPAQUE = /^(?:var|env|attr|if|inherit|expression)$|^--|[^\x01-\x7f]/i;

// ASCII lookup tables for the UTF-8 byte scanner.
const HEX_ASCII = new Uint8Array(128);
const NAME_PLAIN_ASCII = new Uint8Array(128); // [-\w\0]
for (let c = 48; c <= 57; c++) { HEX_ASCII[c] = 1; NAME_PLAIN_ASCII[c] = 1; }
for (let c = 65; c <= 70; c++) HEX_ASCII[c] = 1;
for (let c = 97; c <= 102; c++) HEX_ASCII[c] = 1;
for (let c = 65; c <= 90; c++) NAME_PLAIN_ASCII[c] = 1;
for (let c = 97; c <= 122; c++) NAME_PLAIN_ASCII[c] = 1;
NAME_PLAIN_ASCII[0] = NAME_PLAIN_ASCII[45] = NAME_PLAIN_ASCII[95] = 1; // \0 - _

// Gap replacement modes stored in the per-statement pending gap buffer.
const M_EMPTY = 0;
const M_SPACE = 1;
const M_BREAK = 2;
const M_BLANK_BREAK = 3;

// Slot types for deferred statement-end resolution.
const NONE = 0, COMMA = 1, IN_VALUE = 2, COMBINATOR = 3;
// How much of a declaration has been read. A statement that can't be one is OTHER.
const START = 0, NAMED = 1, VALUE = 2, OTHER = 3;

function isSpaceByte(c) {
  return c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
}

function isLineEndByte(c) {
  return c === 10 || c === 12 || c === 13;
}

/** Whether whitespace put at `i` would become part of the hex escape ahead of it. */
function endsInEscapeBytes(src, i) {
  let p = i - 1;
  let hex = 0;
  while (p >= 0 && hex < 6) {
    const c = src[p];
    if (c < 128 && HEX_ASCII[c]) {
      hex++;
      p--;
    } else break;
  }
  if (hex === 0 || p < 0 || src[p] !== 92) return false; // '\\'
  let slashes = 0;
  while (p >= 0 && src[p] === 92) {
    slashes++;
    p--;
  }
  return (slashes & 1) === 1;
}

function nameEndBytes(src, i, n) {
  let p = i;
  if (p < n && (src[p] === 35 || src[p] === 64)) p++; // # or @
  const bodyStart = p;
  while (p < n) {
    const c = src[p];
    if (c < 128) {
      if (NAME_PLAIN_ASCII[c]) {
        p++;
      } else if (c === 92 && p + 1 < n) {
        const next = src[p + 1];
        if (next === 10 || next === 12 || next === 13) break;
        if (next < 128 && HEX_ASCII[next]) {
          let q = p + 2;
          const lim = p + 7 < n ? p + 7 : n;
          while (q < lim && src[q] < 128 && HEX_ASCII[src[q]]) q++;
          if (q < n) {
            const ws = src[q];
            if (ws === 13 && q + 1 < n && src[q + 1] === 10) q += 2;
            else if (ws === 32 || ws === 9 || ws === 10 || ws === 12 || ws === 13) q++;
          }
          p = q;
        } else {
          // Skip one full UTF-8 character after '\'
          p += 2;
          while (p < n && (src[p] & 0xc0) === 0x80) p++;
        }
      } else {
        break;
      }
    } else {
      p++;
    }
  }
  return p > bodyStart ? p : i;
}

function stringEndBytes(src, i, n) {
  const quote = src[i++];
  while (i < n) {
    const c = src[i];
    if (c === quote) return i + 1;
    if (c === 10 || c === 12 || c === 13) return i;
    if (c === 92) {
      i++;
      if (i >= n) return n;
      const next = src[i];
      if (next === 13 && i + 1 < n && src[i + 1] === 10) {
        i += 2;
        continue;
      }
      if (next < 128 && HEX_ASCII[next]) {
        const lim = i + 6 < n ? i + 6 : n;
        i++;
        while (i < lim && src[i] < 128 && HEX_ASCII[src[i]]) i++;
        if (i < n) {
          const ws = src[i];
          if (ws === 13 && i + 1 < n && src[i + 1] === 10) i += 2;
          else if (ws === 32 || ws === 9 || ws === 10 || ws === 12 || ws === 13) i++;
        }
        continue;
      }
      i++;
      continue;
    }
    i++;
  }
  return n;
}

function commentEndBytes(src, i, n) {
  let p = i + 2;
  while (p + 1 < n) {
    p = src.indexOf(42, p);
    if (p < 0 || p + 1 >= n) return n;
    if (src[p + 1] === 47) return p + 2;
    p++;
  }
  return n;
}

function urlEndBytes(src, i, n) {
  while (i < n && isSpaceByte(src[i])) i++;
  if (i >= n) return n;
  const c = src[i];
  if (c === 34 || c === 39) return -1;
  while (i < n) {
    const b = src[i];
    if (b === 92) i += 2;
    else if (b === 41) return i + 1;
    else i++;
  }
  return n;
}

function unescapedStr(src, from, to) {
  const s = decodeBytes(src.subarray(from, to), to - from);
  return s.includes("\\")
    ? s.replace(ESCAPE, (_, hex, char) => char ?? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)))
    : s;
}

function hasBackslashBytes(src, from, to) {
  for (let p = from; p < to; p++) if (src[p] === 92) return true;
  return false;
}

function isUrlNameBytes(src, from, to) {
  const len = to - from;
  if (len === 3) {
    const b0 = src[from] | 32;
    const b1 = src[from + 1] | 32;
    const b2 = src[from + 2] | 32;
    if (b0 === 117 && b1 === 114 && b2 === 108) return true;
  }
  if (!hasBackslashBytes(src, from, to)) return false;
  return unescapedStr(src, from, to).toLowerCase() === "url";
}

function tokenEndBytes(src, i, n) {
  const c = src[i];
  if (c === 34 || c === 39) return stringEndBytes(src, i, n);
  if (c === 47 && i + 1 < n && src[i + 1] === 42) return commentEndBytes(src, i, n);
  const to = nameEndBytes(src, i, n);
  if (to === i) return i + 1;
  if (to < n && src[to] === 40 && isUrlNameBytes(src, i, to)) {
    const url = urlEndBytes(src, to + 1, n);
    if (url >= 0) return url;
  }
  return to;
}

function isOpaqueFnBytes(src, from, to) {
  if (from >= to) return false;
  let hasSlash = false;
  for (let p = from; p < to; p++) {
    const b = src[p];
    if (b === 92) hasSlash = true;
    else if (b >= 128 || b === 0) return true;
  }
  if (hasSlash) return OPAQUE.test(unescapedStr(src, from, to));
  const len = to - from;
  const b0 = src[from];
  if (len >= 2 && b0 === 45 && src[from + 1] === 45) return true; // --
  if (len === 2) return (b0 | 32) === 105 && (src[from + 1] | 32) === 102; // if
  if (len === 3) {
    const c0 = b0 | 32, c1 = src[from + 1] | 32, c2 = src[from + 2] | 32;
    return (c0 === 118 && c1 === 97 && c2 === 114) || (c0 === 101 && c1 === 110 && c2 === 118); // var, env
  }
  if (len === 4) {
    return (b0 | 32) === 97 && (src[from + 1] | 32) === 116 && (src[from + 2] | 32) === 116 && (src[from + 3] | 32) === 114; // attr
  }
  if (len === 7) {
    return (
      (b0 | 32) === 105 && (src[from + 1] | 32) === 110 && (src[from + 2] | 32) === 104 &&
      (src[from + 3] | 32) === 101 && (src[from + 4] | 32) === 114 && (src[from + 5] | 32) === 105 && (src[from + 6] | 32) === 116
    ); // inherit
  }
  if (len === 10) {
    return OPAQUE.test(decodeBytes(src.subarray(from, to), len));
  }
  return false;
}

function isPropertyBytes(src, from, to) {
  if (from >= to || src[to - 1] === 41) return false; // !word.endsWith(")")
  let p = from;
  if (src[p] === 45) p++; // optional leading '-'
  if (p >= to) return false;
  const first = src[p];
  if (!((first >= 97 && first <= 122) || (first >= 65 && first <= 90) || first === 95 || (first === 92 && p + 1 < to))) {
    return false;
  }
  p += first === 92 ? 2 : 1;
  while (p < to) {
    const b = src[p];
    if (b === 0 || b >= 128) return false;
    p++;
  }
  return true;
}

function isCustomBytes(src, from, to) {
  const c = src[from];
  if (c === 45) {
    if (from + 1 < to && src[from + 1] === 45) return true;
    return hasBackslashBytes(src, from, to) && unescapedStr(src, from, to).startsWith("--");
  }
  if (c === 92) return unescapedStr(src, from, to).startsWith("--");
  return false;
}

function isCombinatorBytes(src, i, n) {
  const c = src[i];
  if (c === 126) return true; // ~
  if (c === 62) return i < 2 || src[i - 1] !== 45 || src[i - 2] !== 45; // >
  if (c === 43) {
    const next = i + 1 < n ? src[i + 1] : 0;
    return !(next === 46 || (next >= 48 && next <= 57)); // + not followed by digit or .
  }
  return false;
}

function closerForByte(c) {
  return c === 40 ? 41 : c === 91 ? 93 : c === 123 ? 125 : 0;
}

function verbatimEndBytes(src, i, n, isValue, spaces, nameFrom) {
  const open = [];
  let opaque = 0;
  let solid = i;
  while (i < n) {
    const c = src[i];
    if (isValue && open.length === 0 && (c === 59 || c === 125)) return c === 59 ? i : solid;
    const closer = closerForByte(c);
    if (closer !== 0) {
      open.push(closer);
      if (spaces && opaque === 0 && (c === 123 || (c === 40 && isOpaqueFnBytes(src, nameFrom, i)))) {
        opaque = open.length;
      }
    } else if (open.length > 0 && c === open[open.length - 1]) {
      if (open.length === opaque) opaque = 0;
      open.pop();
      if (!isValue && open.length === 0) return i + 1;
    }
    nameFrom = i;
    i = tokenEndBytes(src, i, n);
    if (c === 44 && spaces && opaque === 0 && (i >= n || (!isSpaceByte(src[i]) && src[i] !== 41 && src[i] !== 44))) {
      spaces.push(i);
    }
    if (!isSpaceByte(c)) solid = i;
  }
  return i;
}

function cssBytes(src) {
  const end = src.length;
  let out = new Uint8Array(Math.max(256, end + (end >> 1)));
  let outCap = out.length;
  let w = 0;
  let copied = 0;

  let depth = 0;
  let i = 0;
  let gap = 0;
  let breaks = 0;
  let wantBreak = false;
  let empty = false;
  let bare = false;
  let going = false;
  let atRule = false;
  let part = START;
  let string = false;
  let token = 0;
  let slot = NONE;

  // Per-statement gap buffer (flushed into `out` at `{`, `}`, `;`, or EOF).
  let gCap = 64;
  let gFrom = new Int32Array(gCap);
  let gTo = new Int32Array(gCap);
  let gMode = new Uint8Array(gCap);
  let gLevel = new Uint8Array(gCap);
  let gSlot = new Uint8Array(gCap);
  let gLen = 0;

  const spaces = [];

  const pushGap = (from, to, mode, level, sl) => {
    if (gLen >= gCap) {
      gCap *= 2;
      const nf = new Int32Array(gCap); nf.set(gFrom); gFrom = nf;
      const nt = new Int32Array(gCap); nt.set(gTo); gTo = nt;
      const nm = new Uint8Array(gCap); nm.set(gMode); gMode = nm;
      const nl = new Uint8Array(gCap); nl.set(gLevel); gLevel = nl;
      const ns = new Uint8Array(gCap); ns.set(gSlot); gSlot = ns;
    }
    gFrom[gLen] = from;
    gTo[gLen] = to;
    gMode[gLen] = mode;
    gLevel[gLen] = level < MAX_INDENT_BYTES ? level : MAX_INDENT_BYTES;
    gSlot[gLen] = sl;
    gLen++;
  };

  const flushGaps = (fillComb, breakCommas, breakDepth, fillVal) => {
    for (let k = 0; k < gLen; k++) {
      let mode = gMode[k];
      let level = gLevel[k];
      const sl = gSlot[k];
      if (sl === COMMA) {
        if (breakCommas) {
          mode = M_BREAK;
          level = breakDepth < MAX_INDENT_BYTES ? breakDepth : MAX_INDENT_BYTES;
        } else if (fillVal && mode === M_EMPTY) {
          mode = M_SPACE;
        }
      } else if (sl === COMBINATOR && fillComb) {
        mode = M_SPACE;
      } else if (sl === IN_VALUE && fillVal) {
        mode = M_SPACE;
      }
      const gf = gFrom[k];
      const gt = gTo[k];
      // Skip if source gap already matches desired output.
      if (mode === M_EMPTY && gf === gt) continue;
      if (mode === M_SPACE && gt === gf + 1 && src[gf] === 32) continue;
      const copyLen = gf - copied;
      const need = copyLen + 256;
      if (w + need > outCap) {
        out = growBuffer(out, w, w + need);
        outCap = out.length;
      }
      if (copyLen > 0) {
        if (copyLen <= 64) {
          for (let p = copied; p < gf; p++) out[w++] = src[p];
        } else {
          out.set(src.subarray(copied, gf), w);
          w += copyLen;
        }
      }
      if (mode === M_SPACE) {
        out[w++] = 32;
      } else if (mode >= M_BREAK) {
        if (mode === M_BLANK_BREAK) out[w++] = 10;
        out[w++] = 10;
        const nSp = level << 1;
        const spEnd = w + nSp;
        while (w < spEnd) {
          out[w] = 32;
          out[w + 1] = 32;
          w += 2;
        }
      }
      copied = gt;
    }
    gLen = 0;
  };

  const place = (level, added, closing, spaced) => {
    let mode;
    if (gap === 0 || (closing && empty)) mode = M_EMPTY;
    else if (breaks !== 0 || added) mode = breaks > 1 && !closing && !empty ? M_BLANK_BREAK : M_BREAK;
    else mode = i > gap || spaced ? M_SPACE : M_EMPTY;

    const sl =
      slot === COMMA
        ? COMMA
        : mode === M_EMPTY && slot !== NONE
          ? slot
          : NONE;
    if (sl !== NONE) {
      pushGap(gap, i, mode, level, sl);
    } else if (!(mode === M_EMPTY && i === gap) && !(mode === M_SPACE && i === gap + 1 && src[gap] === 32)) {
      pushGap(gap, i, mode, level, NONE);
    }
  };

  const pass = (to) => {
    token = i;
    i = gap = to;
    breaks = 0;
    wantBreak = empty = bare = string = false;
    slot = NONE;
  };

  const endStatement = () => {
    going = atRule = false;
    part = START;
    wantBreak = true;
  };

  while (i < end) {
    let c = src[i];
    if (c <= 32) {
      while (i < end) {
        c = src[i];
        if (c === 32 || c === 9 || c === 10 || c === 12 || c === 13) {
          if ((c === 10 || c === 12 || c === 13) && !(c === 13 && i + 1 < end && src[i + 1] === 10)) breaks++;
          i++;
        } else {
          break;
        }
      }
      if (i >= end) break;
    }

    if (c === 47 && i + 1 < end && src[i + 1] === 42) { // /*
      const wanted = wantBreak;
      const only = bare;
      place(depth + (going ? 1 : 0), false, false, false);
      pass(commentEndBytes(src, i, end));
      wantBreak = wanted;
      bare = only;
    } else if (c === 123) { // {
      if (slot !== COMMA) slot = NONE;
      place(depth, wantBreak, false, !endsInEscapeBytes(src, i));
      flushGaps(!atRule, !atRule, depth, false);
      pass(i + 1);
      endStatement();
      depth++;
      empty = bare = true;
    } else if (c === 125 && depth > 0) { // }
      depth--;
      slot = NONE;
      const isVal = part === VALUE;
      place(depth, !bare && !(i === gap && endsInEscapeBytes(src, i)), true, false);
      flushGaps(false, false, 0, isVal);
      pass(i + 1);
      endStatement();
    } else if (c === 59) { // ;
      slot = NONE;
      const isVal = part === VALUE;
      place(depth, wantBreak, false, false);
      flushGaps(false, false, 0, isVal);
      pass(i + 1);
      endStatement();
    } else {
      const starts = !going;
      const joins = !starts && part !== VALUE && isCombinatorBytes(src, i, end);
      if (
        slot === NONE &&
        ((joins && !endsInEscapeBytes(src, i)) ||
          (c === 33 && part === VALUE && !endsInEscapeBytes(src, i) && (i === 0 || src[i - 1] !== 60)))
      ) {
        slot = joins ? COMBINATOR : IN_VALUE;
      }
      const level = depth + (going ? 1 : 0);
      const nameFrom = i === gap ? token : i;
      place(level, wantBreak, false, false);
      going = true;
      if (c === 40 || c === 91) { // ( [
        if (part !== VALUE) {
          part = OTHER;
          pass(verbatimEndBytes(src, i, end, false, null, nameFrom));
          continue;
        }
        spaces.length = 0;
        const to = verbatimEndBytes(src, i, end, false, spaces, nameFrom);
        for (let s = 0; s < spaces.length; s++) {
          const at = spaces[s];
          pushGap(at, at, M_EMPTY, 0, IN_VALUE);
        }
        pass(to);
        continue;
      }
      if (starts) atRule = c === 64; // @
      const to = tokenEndBytes(src, i, end);
      let after = NONE;
      if (part === START) {
        const isCustom = (c === 45 || c === 92) && isCustomBytes(src, i, to);
        if (c !== 42 || !starts) part = !isCustom && isPropertyBytes(src, i, to) ? NAMED : OTHER;
        if (isCustom && starts && depth > 0) {
          let colon = to;
          while (colon < end) {
            const cb = src[colon];
            if (isSpaceByte(cb)) colon++;
            else if (cb === 47 && colon + 1 < end && src[colon + 1] === 42) colon = commentEndBytes(src, colon, end);
            else break;
          }
          if (colon < end && src[colon] === 58) {
            pass(verbatimEndBytes(src, colon + 1, end, true, null, colon + 1));
            continue;
          }
        }
      } else if (part === NAMED) {
        part = c === 58 && depth > 0 ? VALUE : OTHER;
        if (part === VALUE) after = IN_VALUE;
      }
      if (c === 44) after = COMMA;
      else if (joins || (starts && isCombinatorBytes(src, i, end))) after = COMBINATOR;
      pass(to);
      slot = after;
      string = c === 34 || c === 39;
    }
  }

  flushGaps(false, false, 0, false);
  const broken = breaks !== 0 && (string || (gap > 0 && src[gap - 1] === 92));
  const tailEnd = broken ? end : gap;
  const tailLen = tailEnd - copied;
  if (tailLen > 0) {
    if (w + tailLen > outCap) {
      out = growBuffer(out, w, w + tailLen);
    }
    out.set(src.subarray(copied, tailEnd), w);
    w += tailLen;
  }
  return { out, length: w };
}

/** Byte-buffer CSS layout: formats UTF-8 `src` into `{ out, length }` with zero intermediate string decoding. */
export const cssToBytes = cssBytes;

// --- UTF-16 fallback (only for strings containing unpaired surrogates) ---

const endsInEscape = (text, i) => OPEN_ESCAPE.test(text.slice(Math.max(0, i - 16), i));
const unescaped = (name) =>
  name.includes("\\")
    ? name.replace(ESCAPE, (_, hex, char) => char ?? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)))
    : name;

function nameEnd(text, i) {
  NAME.lastIndex = i;
  return NAME.test(text) ? NAME.lastIndex : i;
}

function stringEnd(text, i) {
  const quote = text.charCodeAt(i++);
  for (; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === quote) return i + 1;
    if (isLineEnd(c)) return i;
    if (c === 92) {
      IN_STRING.lastIndex = i + 1;
      i = IN_STRING.test(text) ? IN_STRING.lastIndex - 1 : i;
    }
  }
  return text.length;
}

const commentEnd = (text, i) => past(text, "*/", i + 2);
const isComment = (text, i) => text.charCodeAt(i) === 47 && text.charCodeAt(i + 1) === 42;

function urlEnd(text, i) {
  while (isSpace(text.charCodeAt(i))) i++;
  const c = text.charCodeAt(i);
  if (c === 34 || c === 39) return -1;
  for (; i < text.length; i++) {
    if (text.charCodeAt(i) === 92) i++;
    else if (text.charCodeAt(i) === 41) return i + 1;
  }
  return text.length;
}

function tokenEnd(text, i) {
  const c = text.charCodeAt(i);
  if (c === 34 || c === 39) return stringEnd(text, i);
  if (isComment(text, i)) return commentEnd(text, i);
  const to = nameEnd(text, i);
  if (to === i) return i + 1;
  if (text.charCodeAt(to) === 40 && unescaped(text.slice(i, to)).toLowerCase() === "url") {
    const url = urlEnd(text, to + 1);
    if (url >= 0) return url;
  }
  return to;
}

const CLOSERS = { "(": ")", "[": "]", "{": "}" };

function verbatimEnd(text, i, isValue, spaces, name = i) {
  const open = [];
  let opaque = 0;
  let solid = i;
  while (i < text.length) {
    const char = text[i];
    if (isValue && !open.length && (char === ";" || char === "}")) return char === ";" ? i : solid;
    if (CLOSERS[char]) {
      open.push(CLOSERS[char]);
      if (spaces && !opaque && (char === "{" || (char === "(" && OPAQUE.test(unescaped(text.slice(name, i)))))) opaque = open.length;
    } else if (char === open.at(-1)) {
      if (open.length === opaque) opaque = 0;
      open.pop();
      if (!isValue && !open.length) return i + 1;
    }
    name = i;
    i = tokenEnd(text, i);
    if (char === "," && spaces && !opaque && !isSpace(text.charCodeAt(i)) && text[i] !== ")" && text[i] !== ",") spaces.push(i);
    if (!isSpace(char.charCodeAt(0))) solid = i;
  }
  return i;
}

const NOTHING = {};
const CLOSING = { closing: true };

function isCombinator(text, i) {
  const c = text.charCodeAt(i);
  if (c === 126) return true;
  if (c === 62) return text.charCodeAt(i - 1) !== 45 || text.charCodeAt(i - 2) !== 45;
  return c === 43 && !/[\d.]/.test(text[i + 1]);
}

function cssUtf16(text) {
  const end = text.length;
  const out = [];
  let copied = 0;
  let depth = 0;
  let i = 0;
  let gap = 0;
  let breaks = 0;
  let wantBreak = false;
  let empty = false;
  let bare = false;
  let going = false;
  let atRule = false;
  let part = START;
  let string = false;
  let token = 0;
  let slot = NONE;
  const commas = [];
  const inValue = [];
  const combinators = [];

  function place(level, added, { closing = false, spaced = false } = NOTHING) {
    let space;
    if (gap === 0 || (closing && empty)) space = "";
    else if (breaks || added) space = breaks > 1 && !closing && !empty ? `\n${lineBreak(level)}` : lineBreak(level);
    else space = i > gap || spaced ? " " : "";
    if (slot === COMMA) commas.push(out.length + 1);
    if (space === "" && slot !== NONE) (slot === COMBINATOR ? combinators : inValue).push(out.length + 1);
    else if (slot !== COMMA && space === text.slice(gap, i)) return;
    out.push(text.slice(copied, gap), space);
    copied = i;
  }

  function pass(to) {
    token = i;
    i = gap = to;
    breaks = 0;
    wantBreak = empty = bare = string = false;
    slot = NONE;
  }

  function fill(gaps) {
    for (const at of gaps) out[at] = " ";
  }

  function endStatement() {
    going = atRule = false;
    part = START;
    commas.length = inValue.length = combinators.length = 0;
    wantBreak = true;
  }

  while (i < end) {
    let c = text.charCodeAt(i);
    while (isSpace(c)) {
      if (isLineEnd(c) && !(c === 13 && text.charCodeAt(i + 1) === 10)) breaks++;
      c = text.charCodeAt(++i);
    }
    if (i >= end) break;

    if (isComment(text, i)) {
      const wanted = wantBreak;
      const only = bare;
      place(depth + (going ? 1 : 0), false);
      pass(commentEnd(text, i));
      wantBreak = wanted;
      bare = only;
    } else if (c === 123) {
      if (slot !== COMMA) slot = NONE;
      place(depth, wantBreak, { spaced: !endsInEscape(text, i) });
      if (!atRule) {
        fill(combinators);
        for (const at of commas) out[at] = lineBreak(depth);
      }
      pass(i + 1);
      endStatement();
      depth++;
      empty = bare = true;
    } else if (c === 125 && depth > 0) {
      depth--;
      slot = NONE;
      if (part === VALUE) fill(inValue);
      place(depth, !bare && !(i === gap && endsInEscape(text, i)), CLOSING);
      pass(i + 1);
      endStatement();
    } else if (c === 59) {
      slot = NONE;
      if (part === VALUE) fill(inValue);
      place(depth, wantBreak);
      pass(i + 1);
      endStatement();
    } else {
      const starts = !going;
      const joins = !starts && part !== VALUE && isCombinator(text, i);
      if (slot === NONE && ((joins && !endsInEscape(text, i)) || (c === 33 && part === VALUE && !endsInEscape(text, i) && text.charCodeAt(i - 1) !== 60))) slot = joins ? COMBINATOR : IN_VALUE;
      const level = depth + (going ? 1 : 0);
      const name = i === gap ? token : i;
      place(level, wantBreak);
      going = true;
      if (c === 40 || c === 91) {
        if (part !== VALUE) {
          part = OTHER;
          pass(verbatimEnd(text, i, false));
          continue;
        }
        const spaces = [];
        const to = verbatimEnd(text, i, false, spaces, name);
        for (const at of spaces) {
          inValue.push(out.length + 1);
          out.push(text.slice(copied, at), "");
          copied = at;
        }
        pass(to);
        continue;
      }
      if (starts) atRule = c === 64;
      const to = tokenEnd(text, i);
      let after = NONE;
      if (part === START) {
        const word = text.slice(i, to);
        const isCustom = (c === 45 || c === 92) && unescaped(word).startsWith("--");
        if (c !== 42 || !starts) part = !isCustom && PROPERTY.test(word) && !word.endsWith(")") ? NAMED : OTHER;
        if (isCustom && starts && depth > 0) {
          let colon = to;
          while (isSpace(text.charCodeAt(colon)) || isComment(text, colon)) colon = isComment(text, colon) ? commentEnd(text, colon) : colon + 1;
          if (text.charCodeAt(colon) === 58) {
            pass(verbatimEnd(text, colon + 1, true));
            continue;
          }
        }
      } else if (part === NAMED) {
        part = c === 58 && depth > 0 ? VALUE : OTHER;
        if (part === VALUE) after = IN_VALUE;
      }
      if (c === 44) after = COMMA;
      else if (joins || (starts && isCombinator(text, i))) after = COMBINATOR;
      pass(to);
      slot = after;
      string = c === 34 || c === 39;
    }
  }

  const broken = breaks && (string || text.charCodeAt(gap - 1) === 92);
  out.push(text.slice(copied, broken ? end : gap));
  return out.join("");
}

export function css(text) {
  if (!text) return "";
  if (text.length >= 512) {
    const src = encodeSafe(text);
    if (src) {
      const { out, length } = cssBytes(src);
      return decodeBytes(out, length);
    }
  }
  return cssUtf16(text);
}
