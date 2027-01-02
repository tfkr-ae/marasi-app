// Lays out JavaScript by its tokens, following just enough of the grammar to
// know what a brace, a slash or a line break means where it stands. It never
// builds a syntax tree, so code that is cut short or invalid is laid out as
// far as it can be read.
//
// A line break can end a statement in JavaScript, so two rules hold for every
// gap between tokens. A gap with a line break in the source keeps one. A new
// one is only added where it can't end a statement early or late: after `{`,
// `;`, `,`, the colon of a `case` and the head of a body without braces, ahead
// of `}`, and after the `}` of a block. Template literals are copied whole, code
// inside `${}` included.
//
// On a line, spaces are added around what joins two operands and after what
// introduces one, and none are taken away. Where the scanner can't tell the
// two kinds of operator apart, the spacing stays as it was written.
import { decodeBytes, encodeSafe, growBuffer, MAX_INDENT_BYTES } from "./bytes.js";
import { isSpace, lineBreak, past } from "./lines.js";

// What a frame of the stack holds. BLOCK (the text itself, too) and SWITCH
// hold statements.
const BLOCK = 0, SWITCH = 1, OBJECT = 2, CLASS = 3, PAREN = 4, BRACKET = 5, TEMPLATE = 6;

// What a closed frame leaves behind it.
const VALUE = 0; // an operand
const STATEMENT = 1; // the end of a statement
const MEMBER = 2; // the end of a class member
const HEAD = 3; // the head of a statement whose body comes next: `if (…)`
const PARAMS = 4; // a function's parameters: its body comes next
const SWITCH_HEAD = 5;

// `await` outside any function: an operator only if the text is a module.
const TOP_LEVEL = 2;

// The token before the one at hand, where that matters. These are also the
// words with a meaning of their own.
const NONE = 0, OTHER = 1, NAME = 2, DOT = 3, COMMA = 4, ARROW = 5, STAR = 6, AT = 7, BLOCK_END = 8, CASE_END = 9;
const ASYNC = 10, AWAIT = 11, YIELD = 12, OF = 13, STATIC = 14, ACCESSOR = 15, LET = 16;
const VAR = 17, FUNCTION = 18, CLASS_WORD = 19, CONTROL = 20, FOR = 21, WHILE = 22, SWITCH_WORD = 23, CATCH = 24;
const ELSE = 25, FINALLY = 26, DO = 27, TRY = 28, RETURN = 29, BREAK = 30, DEBUGGER = 31, CASE = 32, DEFAULT = 33;
const EXPORT = 34, IMPORT = 35, OPERATOR = 36, IN = 37, DO_WHILE = 38, SWITCH_HEAD_END = 39, IMPORT_WORD = 40, IF = 41;

const WORD_ENTRIES = Object.entries({
  async: ASYNC, await: AWAIT, yield: YIELD, of: OF, static: STATIC, get: ACCESSOR, set: ACCESSOR, accessor: ACCESSOR,
  let: LET, var: VAR, const: VAR, function: FUNCTION, class: CLASS_WORD, if: IF, with: CONTROL, for: FOR,
  while: WHILE, switch: SWITCH_WORD, catch: CATCH, else: ELSE, finally: FINALLY, do: DO, try: TRY, return: RETURN,
  break: BREAK, continue: BREAK, debugger: DEBUGGER, case: CASE, default: DEFAULT, export: EXPORT, import: IMPORT,
  throw: OPERATOR, typeof: OPERATOR, void: OPERATOR, delete: OPERATOR, new: OPERATOR, extends: OPERATOR,
  in: IN, instanceof: IN,
});
const WORDS = new Map(WORD_ENTRIES);
const LONGEST_WORD = 10;

// Open-addressed hash table for zero-allocation keyword lookup on UTF-8 bytes (lengths 3..10).
const KW_SIZE = 128;
const KW_MASK = KW_SIZE - 1;
const KW_HASH = new Int32Array(KW_SIZE);
const KW_TOKEN = new Uint8Array(KW_SIZE);
const KW_STR = new Array(KW_SIZE).fill("");
for (const [word, tok] of WORD_ENTRIES) {
  if (word.length < 3) continue;
  let h = 2166136261;
  for (let k = 0; k < word.length; k++) h = Math.imul(h ^ word.charCodeAt(k), 16777619);
  const hi = h | 0;
  let slot = hi & KW_MASK;
  while (KW_TOKEN[slot] !== 0) slot = (slot + 1) & KW_MASK;
  KW_HASH[slot] = hi;
  KW_TOKEN[slot] = tok;
  KW_STR[slot] = word;
}

// ASCII byte classification tables.
const NAME_START_ASCII = new Uint8Array(128);
const NAME_PART_ASCII = new Uint8Array(128);
const HEX_ASCII = new Uint8Array(128);
const WORD_CHAR_ASCII = new Uint8Array(128); // \w: 0-9, A-Z, a-z, _
for (let c = 97; c <= 122; c++) { NAME_START_ASCII[c] = 1; NAME_PART_ASCII[c] = 1; WORD_CHAR_ASCII[c] = 1; }
for (let c = 65; c <= 90; c++) { NAME_START_ASCII[c] = 1; NAME_PART_ASCII[c] = 1; WORD_CHAR_ASCII[c] = 1; }
for (let c = 48; c <= 57; c++) { NAME_PART_ASCII[c] = 1; HEX_ASCII[c] = 1; WORD_CHAR_ASCII[c] = 1; }
for (let c = 65; c <= 70; c++) HEX_ASCII[c] = 1;
for (let c = 97; c <= 102; c++) HEX_ASCII[c] = 1;
NAME_START_ASCII[95] = NAME_PART_ASCII[95] = WORD_CHAR_ASCII[95] = 1; // _
NAME_START_ASCII[36] = NAME_PART_ASCII[36] = 1; // $
NAME_START_ASCII[92] = 1; // \ (unicode escape start)

// Whether a token at the start of a line starts a statement there.
const NEVER = 0; // it only ever continues one
const ALWAYS = 1; // after an operand it can't continue one: a name, a string
const EITHER = 2; // it continues one that can go on: `(`, `[`, `/`, `+`

const isLineEnd = (c) => c === 10 || c === 13 || c === 0x2028 || c === 0x2029;
const isDigit = (c) => c >= 48 && c <= 57;
const LINE_END = /[\n\r\u2028\u2029]/;
// Whitespace to JavaScript but text to the app, so it stays where it is.
const isWideSpace = (c) =>
  c >= 0xa0 &&
  (c === 0xa0 || c === 0xfeff || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000);
const isNamePart = (c) =>
  (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || isDigit(c) || c === 95 || c === 36 || (c >= 128 && !isWideSpace(c));

const ESCAPE = /\\u(?:[0-9a-fA-F]{4}|\{[0-9a-fA-F]*\}?)/y;
const NUMBER = /0[xXbBoO]\w*|(?:\d[\d_]*)?\.?[\d_]*(?:[eE][+-]?[\d_]+)?n?/y;

// UTF-8 byte helpers for wide whitespace and U+2028/U+2029 line separators.
function utf8WideSpaceLen(src, i, end) {
  const b0 = src[i];
  if (b0 === 0xc2) return i + 1 < end && src[i + 1] === 0xa0 ? 2 : 0; // U+00A0
  if (b0 === 0xe1) return i + 2 < end && src[i + 1] === 0x9a && src[i + 2] === 0x80 ? 3 : 0; // U+1680
  if (b0 === 0xe2) {
    if (i + 2 >= end) return 0;
    const b1 = src[i + 1];
    const b2 = src[i + 2];
    if (b1 === 0x80) return (b2 >= 0x80 && b2 <= 0x8a) || b2 === 0xa8 || b2 === 0xa9 || b2 === 0xaf ? 3 : 0;
    if (b1 === 0x81) return b2 === 0x9f ? 3 : 0;
    return 0;
  }
  if (b0 === 0xe3) return i + 2 < end && src[i + 1] === 0x80 && src[i + 2] === 0x80 ? 3 : 0; // U+3000
  if (b0 === 0xef) return i + 2 < end && src[i + 1] === 0xbb && src[i + 2] === 0xbf ? 3 : 0; // U+FEFF
  return 0;
}

function isUtf8LineSep(src, i, end) {
  return src[i] === 0xe2 && i + 2 < end && src[i + 1] === 0x80 && (src[i + 2] === 0xa8 || src[i + 2] === 0xa9);
}

function hasLineEndBytes(src, from, to) {
  for (let i = from; i < to; i++) {
    const b = src[i];
    if (b === 10 || b === 13) return true;
    if (b === 0xe2 && i + 2 < to && src[i + 1] === 0x80 && (src[i + 2] === 0xa8 || src[i + 2] === 0xa9)) return true;
  }
  return false;
}

function escapeEndBytes(src, i, end) {
  // Matches \\u(?:[0-9a-fA-F]{4}|\{[0-9a-fA-F]*\}?) starting at `i` (where src[i] === 92).
  if (i + 1 >= end || src[i + 1] !== 117) return i; // 'u'
  const c2 = i + 2 < end ? src[i + 2] : 0;
  if (c2 === 123) { // '{'
    let p = i + 3;
    while (p < end && src[p] < 128 && HEX_ASCII[src[p]]) p++;
    if (p < end && src[p] === 125) p++; // '}'
    return p;
  }
  if (
    i + 5 < end &&
    src[i + 2] < 128 && HEX_ASCII[src[i + 2]] &&
    src[i + 3] < 128 && HEX_ASCII[src[i + 3]] &&
    src[i + 4] < 128 && HEX_ASCII[src[i + 4]] &&
    src[i + 5] < 128 && HEX_ASCII[src[i + 5]]
  ) {
    return i + 6;
  }
  return i;
}

function nameEndBytes(src, i, end) {
  for (;;) {
    while (i < end) {
      const b = src[i];
      if (b < 128) {
        if (!NAME_PART_ASCII[b]) break;
        i++;
      } else {
        if (utf8WideSpaceLen(src, i, end) > 0) break;
        i++;
      }
    }
    if (i >= end || src[i] !== 92) return i;
    const next = escapeEndBytes(src, i, end);
    if (next === i) return i;
    i = next;
  }
}

function scanNumberBytes(src, i, end) {
  // Matches /0[xXbBoO]\w*|(?:\d[\d_]*)?\.?[\d_]*(?:[eE][+-]?[\d_]+)?n?/y
  const c0 = src[i];
  if (c0 === 48 && i + 1 < end) {
    const c1 = src[i + 1];
    if (c1 === 120 || c1 === 88 || c1 === 98 || c1 === 66 || c1 === 111 || c1 === 79) {
      let p = i + 2;
      while (p < end && src[p] < 128 && WORD_CHAR_ASCII[src[p]]) p++;
      return p;
    }
  }
  let p = i;
  if (p < end && src[p] >= 48 && src[p] <= 57) {
    p++;
    while (p < end && ((src[p] >= 48 && src[p] <= 57) || src[p] === 95)) p++;
  }
  if (p < end && src[p] === 46) p++;
  while (p < end && ((src[p] >= 48 && src[p] <= 57) || src[p] === 95)) p++;
  if (p < end && (src[p] === 101 || src[p] === 69)) {
    let q = p + 1;
    if (q < end && (src[q] === 43 || src[q] === 45)) q++;
    const dStart = q;
    while (q < end && ((src[q] >= 48 && src[q] <= 57) || src[q] === 95)) q++;
    if (q > dStart) p = q;
  }
  if (p < end && src[p] === 110) p++;
  return p;
}

function lookupWordBytes(src, from, to) {
  const len = to - from;
  if (len === 1 || len > LONGEST_WORD) return NAME;
  const b0 = src[from];
  if (b0 < 97 || b0 > 122) return NAME;
  if (len === 2) {
    const b1 = src[from + 1];
    if (b0 === 105) return b1 === 102 ? IF : b1 === 110 ? IN : NAME; // if, in
    if (b0 === 100 && b1 === 111) return DO; // do
    if (b0 === 111 && b1 === 102) return OF; // of
    return NAME;
  }
  let h = Math.imul(2166136261 ^ b0, 16777619);
  for (let k = from + 1; k < to; k++) {
    const b = src[k];
    if (b < 97 || b > 122) return NAME;
    h = Math.imul(h ^ b, 16777619);
  }
  const hi = h | 0;
  let slot = hi & KW_MASK;
  for (;;) {
    const tok = KW_TOKEN[slot];
    if (tok === 0) return NAME;
    if (KW_HASH[slot] === hi) {
      const s = KW_STR[slot];
      if (s.length === len) {
        let eq = true;
        for (let k = 0; k < len; k++) {
          if (src[from + k] !== s.charCodeAt(k)) { eq = false; break; }
        }
        if (eq) return tok;
      }
    }
    slot = (slot + 1) & KW_MASK;
  }
}

function lineEndBytes(src, i, end) {
  while (i < end) {
    const b = src[i];
    if (b === 10 || b === 13) return i;
    if (b === 0xe2 && isUtf8LineSep(src, i, end)) return i;
    i++;
  }
  return end;
}

function pastBlockCommentBytes(src, i, end) {
  while (i + 1 < end) {
    const p = src.indexOf(42, i); // '*'
    if (p < 0 || p + 1 >= end) return end;
    if (src[p + 1] === 47) return p + 2; // '/'
    i = p + 1;
  }
  return end;
}

function joinerEndBytes(src, i, end) {
  const c = src[i++];
  let next = i < end ? src[i] : 0;
  if (next === c ? c === 38 || c === 42 || (c >= 60 && c <= 63) || c === 124 : c === 33) {
    next = ++i < end ? src[i] : 0;
  }
  if (c === 62 && next === 62 && src[i - 1] === 62) {
    next = ++i < end ? src[i] : 0;
  }
  return next === 61 ? i + 1 : i;
}

function stringEndBytes(src, i, end) {
  const quote = src[i++];
  while (i < end) {
    const c = src[i];
    if (c === quote) return i + 1;
    if (c === 10 || c === 13) return i;
    if (c === 92) {
      i++;
      if (i < end && src[i] === 13 && i + 1 < end && src[i + 1] === 10) i++;
    }
    i++;
  }
  return end;
}

function regexEndBytes(src, i, end) {
  let inClass = false;
  for (i++; i < end; i++) {
    let c = src[i];
    if (c === 92) {
      if (++i >= end) return end;
      c = src[i];
    } else if (c === 91) inClass = true;
    else if (c === 93) inClass = false;
    else if (c === 47 && !inClass) return nameEndBytes(src, i + 1, end);
    if (c === 10 || c === 13 || (c === 0xe2 && isUtf8LineSep(src, i, end))) return -1;
  }
  return end;
}

function hasHtmlCommentBreakChars(src, from, to) {
  // Matches /["'`/(){}[\]]/
  for (let i = from; i < to; i++) {
    const c = src[i];
    if (c === 34 || c === 39 || c === 96 || c === 47 || c === 40 || c === 41 || c === 123 || c === 125 || c === 91 || c === 93) {
      return true;
    }
  }
  return false;
}

// Monomorphic reusable stack frame (zero per-brace/paren allocation).
class Frame {
  constructor() {
    this.type = BLOCK;
    this.after = STATEMENT;
    this.indent = 0;
    this.close = -1;
    this.empty = true;
    this.bare = true;
    this.going = false;
    this.nest = 0;
    this.ifs = null;
    this.key = false;
    this.ternaries = 0;
    this.yield = false;
    this.await = TOP_LEVEL;
    this.ownAwait = TOP_LEVEL;
    this.classes = null;
    this.binding = false;
    this.module = false;
    this.decorated = false;
    this.inCase = false;
    this.generator = false;
    this.async = false;
    this.cased = false;
    this.isFor = false;
    this.isAsync = false;
    this.hasFn = false;
    this.fnAfter = VALUE;
    this.fnGen = false;
    this.fnAsync = false;
    this.isDo = false;
    this.complete = false;
  }

  init(type, after, indent, outer) {
    this.type = type;
    this.after = after;
    this.indent = indent + 1;
    this.close = indent;
    this.empty = true;
    this.bare = true;
    this.going = false;
    this.nest = 0;
    if (this.ifs !== null) this.ifs.length = 0;
    this.key = type === OBJECT || type === CLASS;
    this.ternaries = 0;
    this.yield = outer ? outer.yield : false;
    this.await = outer ? outer.await : TOP_LEVEL;
    this.ownAwait = this.await;
    if (this.classes !== null) this.classes.length = 0;
    this.binding = false;
    this.module = false;
    this.decorated = false;
    this.inCase = false;
    this.generator = false;
    this.async = false;
    this.cased = false;
    this.isFor = false;
    this.isAsync = false;
    this.hasFn = false;
    this.fnAfter = VALUE;
    this.fnGen = false;
    this.fnAsync = false;
    this.isDo = false;
    this.complete = false;
    return this;
  }
}

class JsByteFormatter {
  constructor(src) {
    this.src = src;
    this.end = src.length;
    this.out = new Uint8Array(Math.max(256, (src.length * 7) >> 2));
    this.outCap = this.out.length;
    this.w = 0;
    this.copied = 0;

    const root = new Frame().init(BLOCK, STATEMENT, -1, null);
    this.frames = [root];
    this.sp = 0;
    this.f = root;
    this.braces = 0;
    this.templates = 0;

    this.operand = true;
    this.start = true;
    this.declaration = false;
    this.complete = false;
    this.prev = NONE;

    this.hasFn = false;
    this.fnAfter = VALUE;
    this.fnGen = false;
    this.fnAsync = false;

    this.hasHead = false;
    this.headAfter = VALUE;
    this.headGen = false;
    this.headAsync = false;

    this.asyncArrow = false;
    this.afterDo = false;

    this.line = 0;
    this.wantBreak = false;
    this.wantSpace = false;
    this.bodyNext = false;
    this.blockNest = 0;
    this.numberEnd = -1;
    this.i = 0;
    this.gap = 0;
    this.breaks = 0;
    this.rest = false;
    this.newline = true;
  }

  indent() {
    const f = this.f;
    if (f.type >= PAREN) return f.indent;
    return f.indent + f.nest + (f.cased ? 1 : 0) + (f.going ? 1 : 0);
  }

  place(depth, added, closing) {
    if (this.templates !== 0 || this.i === 0) return;
    const i = this.i;
    const gap = this.gap;
    const src = this.src;
    let mode = 0; // 0 = empty, 1 = single space, 2 = lineBreak(depth), 3 = "\n" + lineBreak(depth)
    if (gap === 0) {
      if (i + 1 < this.end && src[i] === 35 && src[i + 1] === 33) return; // #!
      if (i === 0) return;
      mode = 0;
    } else if (closing && this.f.empty) {
      if (i === gap) return;
      mode = 0;
    } else if (this.breaks !== 0 || added) {
      this.line = depth;
      mode = this.breaks > 1 && !closing && !this.f.empty ? 3 : 2;
    } else {
      if (i === gap ? !this.wantSpace : i === gap + 1 && src[gap] === 32) return;
      mode = 1;
    }

    const copyLen = gap - this.copied;
    const need = copyLen + 256;
    if (this.w + need > this.outCap) {
      this.out = growBuffer(this.out, this.w, this.w + need);
      this.outCap = this.out.length;
    }
    const out = this.out;
    let w = this.w;
    if (copyLen > 0) {
      if (copyLen <= 64) {
        for (let p = this.copied; p < gap; p++) out[w++] = src[p];
      } else {
        out.set(src.subarray(this.copied, gap), w);
        w += copyLen;
      }
    }
    if (mode === 1) {
      out[w++] = 32;
    } else if (mode >= 2) {
      if (mode === 3) out[w++] = 10;
      out[w++] = 10;
      const spaces = (depth < MAX_INDENT_BYTES ? depth : MAX_INDENT_BYTES) << 1;
      const endSp = w + spaces;
      while (w < endSp) {
        out[w] = 32;
        out[w + 1] = 32;
        w += 2;
      }
    }
    this.w = w;
    this.copied = i;
  }

  startStatement() {
    const f = this.f;
    f.nest = 0;
    this.start = this.operand = true;
    f.going = f.binding = f.module = f.decorated = f.inCase = f.generator = f.async = false;
    f.ternaries = 0;
    if (f.classes !== null) f.classes.length = 0;
    f.await = f.ownAwait;
    if (f.type === CLASS) f.key = true;
  }

  startBody() {
    this.bodyNext = false;
    const f = this.f;
    if (f.type > SWITCH) return;
    f.nest++;
    f.going = false;
    this.wantBreak = true;
  }

  endLine(starts) {
    if (this.bodyNext) this.startBody();
    if (!this.newline || starts === NEVER) return;
    const f = this.f;
    if (f.type === CLASS && f.key) {
      const prev = this.prev;
      if (prev !== STATIC && prev !== ACCESSOR && prev !== STAR) f.going = f.async = f.generator = false;
      return;
    }
    if (f.type > SWITCH && f.type !== CLASS) return;
    if (this.hasFn || this.hasHead || (f.classes !== null && f.classes.length > 0) || this.prev === LET) return;
    const prev = this.prev;
    const cut = prev === RETURN || prev === BREAK || prev === YIELD;
    if (cut || (starts === ALWAYS ? !this.operand : this.complete)) this.startStatement();
  }

  pass(to, token, wantsOperand) {
    this.i = this.gap = to;
    this.breaks = 0;
    this.newline = false;
    this.prev = token;
    this.operand = wantsOperand;
    this.start = this.declaration = this.complete = this.asyncArrow = this.afterDo = this.wantBreak = this.wantSpace = this.bodyNext = false;
    this.hasHead = false;
    const f = this.f;
    f.going = true;
    f.empty = f.bare = false;
  }

  passComment(to) {
    const f = this.f;
    if (this.breaks !== 0) {
      const going = f.going && (this.operand || f.type > SWITCH);
      this.place(f.type >= PAREN ? f.indent : f.indent + f.nest + (f.cased ? 1 : 0) + (going ? 1 : 0), false, false);
    } else {
      this.place(this.line, false, false);
    }
    this.wantSpace = false;
    if (!this.newline && hasLineEndBytes(this.src, this.i, to)) this.newline = true;
    this.i = this.gap = to;
    this.breaks = 0;
    f.empty = false;
  }

  pushFrame(type, after, indent) {
    const outer = this.f;
    const nextSp = ++this.sp;
    let next = this.frames[nextSp];
    if (next === undefined) {
      next = new Frame();
      this.frames[nextSp] = next;
    }
    next.init(type, after, indent, outer);
    return next;
  }

  open(next, to) {
    this.pass(to, OTHER, true);
    this.f = next;
    if (next.type !== PAREN && next.type !== BRACKET) this.braces++;
  }

  close() {
    const closed = this.f;
    if (closed.type !== PAREN && closed.type !== BRACKET) this.braces--;
    if (closed.type === TEMPLATE) this.templates--;
    this.f = this.frames[--this.sp];
    this.line = closed.close;
    return closed;
  }

  openBrace() {
    this.bodyNext = false;
    this.endLine(ALWAYS);
    const f = this.f;
    const added = this.wantBreak && this.prev !== CASE_END;
    const hasClasses = f.classes !== null && f.classes.length > 0;
    const isObject =
      !this.hasHead &&
      this.prev !== ARROW &&
      this.prev !== SWITCH_HEAD_END &&
      !this.start &&
      !(hasClasses && !this.operand) &&
      !(f.type === CLASS && f.key);
    if (!isObject) this.wantSpace = true;
    this.place(isObject || !f.going ? this.indent() : this.line, added, false);

    let next;
    if (isObject) {
      next = this.pushFrame(OBJECT, VALUE, this.line);
      next.complete = f.module;
    } else if (this.hasHead) {
      next = this.pushFrame(BLOCK, this.headAfter, this.line);
      next.yield = this.headGen;
      next.await = next.ownAwait = this.headAsync;
      if (f.type === OBJECT) f.key = false;
    } else if (this.prev === ARROW) {
      next = this.pushFrame(BLOCK, VALUE, this.line);
      next.yield = false;
      next.await = next.ownAwait = this.asyncArrow;
      next.complete = true;
    } else if (hasClasses && !this.operand) {
      next = this.pushFrame(CLASS, f.classes.pop() ? STATEMENT : VALUE, this.line);
    } else if (this.prev === SWITCH_HEAD_END) {
      next = this.pushFrame(SWITCH, STATEMENT, this.line);
    } else if (this.start) {
      next = this.pushFrame(BLOCK, STATEMENT, this.line);
      next.isDo = this.prev === DO;
    } else {
      next = this.pushFrame(BLOCK, MEMBER, this.line);
      next.yield = false;
      next.await = next.ownAwait = false;
    }
    this.open(next, this.i + 1);
    this.start = next.type === BLOCK || next.type === SWITCH;
    this.wantBreak = true;
  }

  closeBrace() {
    if (this.braces === 0) {
      this.wantSpace = false;
      this.place(0, this.wantBreak, false);
      this.pass(this.i + 1, OTHER, true);
      this.start = true;
      return;
    }
    while (this.f.type === PAREN || this.f.type === BRACKET) this.close();
    if (this.f.type === TEMPLATE) {
      this.close();
      return this.template(this.i + 1);
    }
    this.place(this.f.close, !this.f.bare || this.newline, true);
    const closed = this.close();
    this.pass(this.i + 1, OTHER, false);
    if (closed.after === VALUE) {
      this.complete = closed.complete;
    } else {
      this.blockNest = this.f.nest;
      this.startStatement();
      this.wantBreak = true;
      this.prev = BLOCK_END;
      this.afterDo = closed.isDo;
    }
  }

  openParen() {
    this.endLine(EITHER);
    if (this.prev === IMPORT_WORD || this.prev === LET) this.wantSpace = false;
    this.place(this.indent(), this.wantBreak, false);
    const f = this.f;
    const prev = this.prev;
    const next = this.pushFrame(PAREN, VALUE, this.line);
    if (this.hasFn) {
      next.after = PARAMS;
      next.hasFn = true;
      next.fnAfter = this.fnAfter;
      next.fnGen = this.fnGen;
      next.fnAsync = this.fnAsync;
    } else if (f.key && !f.decorated) {
      next.after = PARAMS;
      next.hasFn = true;
      next.fnAfter = f.type === CLASS ? MEMBER : VALUE;
      next.fnGen = f.generator;
      next.fnAsync = f.async && prev !== ASYNC;
    } else if (prev === CONTROL || prev === IF || prev === FOR || prev === WHILE) next.after = HEAD;
    else if (prev === DO_WHILE) next.after = STATEMENT;
    else if (prev === SWITCH_WORD) next.after = SWITCH_HEAD;
    next.isFor = prev === FOR;
    next.isAsync = prev === ASYNC && !this.newline;
    if (next.hasFn) {
      next.yield = next.fnGen;
      next.await = next.ownAwait = next.fnAsync;
    }
    this.hasFn = false;
    this.open(next, this.i + 1);
  }

  closeParen() {
    this.wantSpace = false;
    if (this.f.type !== PAREN) {
      this.place(this.indent(), this.wantBreak, false);
      return this.pass(this.i + 1, OTHER, false);
    }
    this.place(this.f.close, false, true);
    const closed = this.close();
    this.pass(this.i + 1, OTHER, false);
    if (this.f.type === CLASS) this.f.decorated = false;
    if (closed.after === VALUE) {
      this.asyncArrow = closed.isAsync;
    } else if (closed.after === PARAMS) {
      this.hasHead = closed.hasFn;
      this.headAfter = closed.fnAfter;
      this.headGen = closed.fnGen;
      this.headAsync = closed.fnAsync;
    } else if (closed.after === STATEMENT) {
      this.startStatement();
      this.wantBreak = true;
      this.prev = BLOCK_END;
      this.blockNest = -1;
    } else if (closed.after === SWITCH_HEAD) {
      this.prev = SWITCH_HEAD_END;
    } else {
      this.start = this.operand = this.bodyNext = true;
    }
  }

  template(from) {
    const src = this.src;
    const end = this.end;
    for (let j = from; j < end; j++) {
      const c = src[j];
      if (c === 92) j++;
      else if (c === 96) return this.pass(j + 1, NAME, false);
      else if (c === 36 && j + 1 < end && src[j + 1] === 123) {
        this.open(this.pushFrame(TEMPLATE, VALUE, this.line), j + 2);
        this.templates++;
        return;
      }
    }
    this.pass(end, NAME, false);
    this.rest = true;
  }

  keyword(to, token) {
    this.pass(to, token, true);
    this.wantSpace = true;
  }

  joiner(to, starts) {
    this.endLine(starts);
    const joins = !this.operand;
    if (joins) this.wantSpace = true;
    this.place(this.indent(), this.wantBreak, false);
    this.pass(to, OTHER, true);
    this.wantSpace = joins;
  }

  plain(to, starts, wantsOperand) {
    this.endLine(starts);
    this.place(this.indent(), this.wantBreak, false);
    this.pass(to, OTHER, wantsOperand);
  }

  name(to) {
    const f = this.f;
    let word = lookupWordBytes(this.src, this.i, to);
    if (this.prev === DOT) {
      this.place(this.indent(), this.wantBreak, false);
      return this.pass(to, NAME, false);
    }
    if (f.key) {
      this.endLine(ALWAYS);
      if (this.prev !== AT) f.decorated = false;
      this.place(this.indent(), this.wantBreak, false);
      if (word === ASYNC) f.async = true;
      return this.pass(to, word === ASYNC || word === STATIC || word === ACCESSOR ? word : NAME, false);
    }
    if (this.hasFn || this.prev === CLASS_WORD || this.prev === AT) word = NAME;

    if (word === IF && this.prev === ELSE) this.bodyNext = false;
    this.endLine(word === IN ? NEVER : ALWAYS);
    const before = this.prev;
    const starts = this.start;
    const inside = f.going || f.nest > 0;
    const declares = starts || this.declaration;
    const sameLine = !this.newline;
    const isCase = starts && (word === CASE || word === DEFAULT);
    if (word === ELSE && starts && f.ifs !== null && f.ifs.length > 0) f.nest = f.ifs.pop();
    const joins =
      before === BLOCK_END &&
      ((word === ELSE && f.nest === this.blockNest) || word === CATCH || word === FINALLY || (word === WHILE && this.afterDo));
    const ofDo = word === WHILE && this.afterDo;
    if (joins || (!this.operand && (word === IN || (word === OF && f.isFor) || f.module))) this.wantSpace = true;
    if (this.i === this.numberEnd) this.wantSpace = false;
    this.place(isCase ? f.indent : this.indent(), this.wantBreak && !joins, false);

    if (word === NAME) {
      this.pass(to, NAME, false);
      this.complete = (before === BREAK && sameLine) || (f.binding && (before === VAR || before === LET || before === COMMA));
      this.asyncArrow = before === ASYNC && sameLine;
      return;
    }

    switch (word) {
      case ASYNC:
        this.pass(to, ASYNC, false);
        this.declaration = declares;
        return;
      case AWAIT:
        if (before === FOR) return this.keyword(to, FOR);
        if (f.await === TOP_LEVEL) return this.pass(to, AWAIT, true);
        if (f.await) return this.keyword(to, OTHER);
        break;
      case YIELD:
        if (f.yield) return this.keyword(to, YIELD);
        break;
      case OF:
        if (f.isFor && !this.operand) return this.keyword(to, OTHER);
        break;
      case LET:
        if (starts && inside) break;
        this.pass(to, LET, false);
        f.binding = this.wantSpace = starts || f.isFor || before === EXPORT;
        f.module = false;
        return;
      case VAR:
        this.keyword(to, VAR);
        f.binding = true;
        f.module = false;
        return;
      case FUNCTION:
        this.pass(to, OTHER, false);
        this.wantSpace = true;
        this.hasFn = true;
        this.fnAfter = declares ? STATEMENT : VALUE;
        this.fnGen = false;
        this.fnAsync = before === ASYNC && sameLine;
        return;
      case CLASS_WORD:
        this.pass(to, CLASS_WORD, false);
        if (f.classes === null) f.classes = [];
        f.classes.push(declares || f.decorated);
        return;
      case WHILE:
        return this.keyword(to, ofDo ? DO_WHILE : WHILE);
      case IF: {
        if (f.ifs === null) f.ifs = [];
        const ifs = f.ifs;
        while (ifs.length > 0 && ifs[ifs.length - 1] >= f.nest) ifs.pop();
        ifs.push(f.nest);
        return this.keyword(to, IF);
      }
      case CONTROL:
      case FOR:
      case SWITCH_WORD:
      case RETURN:
      case BREAK:
        return this.keyword(to, word);
      case CATCH:
      case ELSE:
      case FINALLY:
      case DO:
      case TRY:
        this.keyword(to, word === CATCH ? CONTROL : word);
        this.start = true;
        this.bodyNext = word === ELSE;
        return;
      case DEBUGGER:
        this.pass(to, OTHER, false);
        this.complete = true;
        return;
      case CASE:
        this.keyword(to, OTHER);
        f.inCase = starts;
        return;
      case DEFAULT:
        this.keyword(to, OTHER);
        if (before === EXPORT) {
          this.declaration = true;
          f.module = false;
        } else f.inCase = starts;
        return;
      case EXPORT:
        this.keyword(to, EXPORT);
        this.declaration = true;
        f.module = starts;
        return;
      case IMPORT:
        this.keyword(to, IMPORT_WORD);
        f.module = starts;
        return;
      case OPERATOR:
      case IN:
        return this.keyword(to, OTHER);
    }
    this.pass(to, NAME, false);
    this.complete = (before === BREAK && sameLine) || (f.binding && (before === VAR || before === LET || before === COMMA));
    this.asyncArrow = before === ASYNC && sameLine;
  }

  run() {
    const src = this.src;
    const end = this.end;
    while (this.i < end && !this.rest) {
      let i = this.i;
      let c = src[i];
      if (c <= 32) {
        let breaks = this.breaks;
        while (i < end) {
          c = src[i];
          if (c === 32 || (c >= 9 && c <= 13)) {
            if (c === 10 || (c === 13 && (i + 1 >= end || src[i + 1] !== 10))) breaks++;
            i++;
          } else {
            break;
          }
        }
        this.i = i;
        this.breaks = breaks;
        if (i >= end) break;
        if (breaks !== 0) this.newline = true;
      }

      if (c < 128) {
        if (NAME_START_ASCII[c]) {
          if (c !== 92) {
            const to = nameEndBytes(src, i + 1, end);
            this.name(to);
            continue;
          }
          const to = nameEndBytes(src, i, end);
          if (to > i) {
            this.name(to);
            continue;
          }
          this.plain(i + 1, NEVER, true);
          continue;
        }
      } else {
        const wsLen = utf8WideSpaceLen(src, i, end);
        if (wsLen > 0) {
          this.passComment(i + wsLen);
          continue;
        }
        const to = nameEndBytes(src, i, end);
        if (to > i) {
          this.name(to);
          continue;
        }
      }

      const next = i + 1 < end ? src[i + 1] : 0;
      const f = this.f;
      switch (c) {
        case 123: // {
          this.openBrace();
          break;
        case 125: // }
          this.closeBrace();
          break;
        case 40: // (
          this.openParen();
          break;
        case 41: // )
          this.closeParen();
          break;
        case 91: // [
          this.endLine(EITHER);
          this.place(this.indent(), this.wantBreak, false);
          this.open(this.pushFrame(BRACKET, VALUE, this.line), i + 1);
          break;
        case 93: // ]
          this.wantSpace = false;
          if (f.type === BRACKET) {
            this.place(f.close, false, true);
            this.close();
            this.pass(i + 1, OTHER, false);
          } else this.plain(i + 1, NEVER, false);
          break;
        case 59: { // ;
          const alone = this.breaks > 0 && this.gap > 0;
          if (alone) f.going = false;
          this.wantSpace = false;
          this.place(this.indent(), this.wantBreak && this.prev !== BLOCK_END && this.prev !== COMMA, false);
          this.pass(i + 1, OTHER, true);
          if (f.type === PAREN || f.type === BRACKET || f.type === TEMPLATE) {
            this.wantSpace = true;
            break;
          }
          this.startStatement();
          if (f.type === OBJECT) f.key = true;
          this.wantBreak = !alone;
          break;
        }
        case 44: // ,
          this.wantSpace = false;
          this.plain(i + 1, NEVER, true);
          this.wantSpace = true;
          this.prev = COMMA;
          f.await = f.ownAwait;
          if (f.type === OBJECT) {
            f.key = this.wantBreak = true;
            f.going = f.generator = f.async = false;
          } else if (f.type <= SWITCH) {
            this.wantBreak = !f.inCase && !f.module;
          }
          break;
        case 58: { // :
          const names = f.type === OBJECT && f.key;
          if (!names && f.ternaries > 0) {
            f.ternaries--;
            this.joiner(i + 1, NEVER);
            break;
          }
          this.wantSpace = false;
          this.plain(i + 1, NEVER, true);
          if (names) f.key = false;
          else if (f.type <= SWITCH) {
            const { inCase, nest } = f;
            this.startStatement();
            if (!inCase) f.nest = nest;
            else {
              f.cased = f.type === SWITCH;
              this.wantBreak = true;
              this.prev = CASE_END;
            }
          } else break;
          this.wantSpace = true;
          break;
        }
        case 63: // ?
          if (next === 46 && !(i + 2 < end && src[i + 2] >= 48 && src[i + 2] <= 57)) {
            this.wantSpace = false;
            this.plain(i + 2, NEVER, false);
            this.prev = DOT;
          } else if (next === 63) this.joiner(joinerEndBytes(src, i, end), NEVER);
          else {
            this.joiner(i + 1, NEVER);
            f.ternaries++;
          }
          break;
        case 34: // "
        case 39: // '
          if (f.module && this.prev === NAME) this.wantSpace = true;
          this.plain(stringEndBytes(src, i, end), ALWAYS, false);
          this.complete = f.module;
          break;
        case 96: // `
          this.endLine(EITHER);
          this.place(this.indent(), this.wantBreak, false);
          this.template(i + 1);
          break;
        case 47: { // /
          if (next === 47) {
            this.passComment(lineEndBytes(src, i, end));
            break;
          }
          if (next === 42) {
            this.passComment(pastBlockCommentBytes(src, i + 2, end));
            break;
          }
          this.endLine(EITHER);
          if (!this.operand) {
            this.joiner(joinerEndBytes(src, i, end), NEVER);
            break;
          }
          if (this.prev === AWAIT) {
            this.place(this.indent(), this.wantBreak, false);
            this.rest = true;
            break;
          }
          const to = regexEndBytes(src, i, end);
          this.plain(to < 0 ? lineEndBytes(src, i, end) : to, NEVER, false);
          break;
        }
        case 46: // .
          if (next >= 48 && next <= 57) {
            this.plain(scanNumberBytes(src, i, end), ALWAYS, false);
            this.numberEnd = this.i;
          } else if (next === 46 && i + 2 < end && src[i + 2] === 46) {
            this.plain(i + 3, NEVER, true);
            f.key = false;
          } else {
            this.wantSpace = false;
            this.plain(i + 1, NEVER, false);
            this.prev = DOT;
          }
          break;
        case 61: // =
          if (next === 62) {
            const isAsync = this.asyncArrow;
            this.joiner(i + 2, NEVER);
            this.prev = ARROW;
            this.asyncArrow = isAsync;
            if (isAsync) f.await = true;
          } else {
            this.joiner(joinerEndBytes(src, i, end), NEVER);
            f.key = false;
          }
          break;
        case 43: // +
        case 45: // -
          if (next !== c) this.joiner(joinerEndBytes(src, i, end), EITHER);
          else if (c === 45 && i + 2 < end && src[i + 2] === 62) {
            if (this.newline) this.passComment(lineEndBytes(src, i, end));
            else {
              this.wantBreak = this.bodyNext = false;
              this.plain(i + 2, NEVER, this.operand);
            }
          } else this.plain(i + 2, ALWAYS, this.operand || this.newline);
          break;
        case 60: // <
          if (!(next === 33 && i + 3 < end && src[i + 2] === 45 && src[i + 3] === 45)) {
            this.joiner(joinerEndBytes(src, i, end), NEVER);
          } else {
            const to = lineEndBytes(src, i, end);
            if (!this.operand && hasHtmlCommentBreakChars(src, i, to)) {
              this.place(this.indent(), false, false);
              this.rest = true;
            } else this.passComment(to);
          }
          break;
        case 42: { // *
          const names = this.hasFn || f.key;
          if (!names && !this.operand) {
            this.joiner(joinerEndBytes(src, i, end), NEVER);
            break;
          }
          const mod = this.prev === IMPORT_WORD || this.prev === EXPORT;
          if (this.hasFn || this.prev === YIELD) this.wantSpace = false;
          this.endLine(f.type === CLASS ? EITHER : NEVER);
          if (this.hasFn) this.fnGen = true;
          else if (f.key) f.generator = true;
          this.place(this.indent(), this.wantBreak, false);
          this.pass(i + 1, names ? STAR : OTHER, !names);
          this.wantSpace = mod;
          break;
        }
        case 33: // !
          if (next === 61) this.joiner(joinerEndBytes(src, i, end), NEVER);
          else this.plain(i + 1, ALWAYS, true);
          break;
        case 126: // ~
          this.plain(i + 1, ALWAYS, true);
          break;
        case 64: { // @
          const declares = this.start || this.declaration;
          this.plain(i + 1, ALWAYS, true);
          this.prev = AT;
          f.decorated = f.key || declares;
          break;
        }
        case 35: { // #
          if (i === 0 && next === 33) {
            this.passComment(lineEndBytes(src, i, end));
            break;
          }
          const to = nameEndBytes(src, i + 1, end);
          this.plain(to, ALWAYS, false);
          break;
        }
        default:
          if (c >= 48 && c <= 57) {
            this.plain(scanNumberBytes(src, i, end), ALWAYS, false);
            this.numberEnd = this.i;
          } else {
            this.joiner(joinerEndBytes(src, i, end), NEVER);
          }
      }
    }

    const tailEnd = this.templates !== 0 || this.rest ? end : this.gap;
    const tailLen = tailEnd - this.copied;
    if (tailLen > 0) {
      if (this.w + tailLen > this.outCap) {
        this.out = growBuffer(this.out, this.w, this.w + tailLen);
        this.outCap = this.out.length;
      }
      this.out.set(src.subarray(this.copied, tailEnd), this.w);
      this.w += tailLen;
    }
    return { out: this.out, length: this.w };
  }
}

// --- UTF-16 fallback (only for strings containing unpaired surrogates) ---

function nameEnd(text, i) {
  for (;;) {
    while (isNamePart(text.charCodeAt(i))) i++;
    if (text.charCodeAt(i) !== 92) return i;
    ESCAPE.lastIndex = i;
    if (!ESCAPE.test(text)) return i;
    i = ESCAPE.lastIndex;
  }
}

function lineEnd(text, i) {
  while (i < text.length && !isLineEnd(text.charCodeAt(i))) i++;
  return i;
}

function joinerEnd(text, i) {
  const c = text.charCodeAt(i++);
  let next = text.charCodeAt(i);
  if (next === c ? c === 38 || c === 42 || (c >= 60 && c <= 63) || c === 124 : c === 33) next = text.charCodeAt(++i);
  if (c === 62 && next === 62 && text.charCodeAt(i - 1) === 62) next = text.charCodeAt(++i);
  return next === 61 ? i + 1 : i;
}

function stringEnd(text, i) {
  const quote = text.charCodeAt(i++);
  for (; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === quote) return i + 1;
    if (c === 10 || c === 13) return i;
    if (c === 92 && text.charCodeAt(++i) === 13 && text.charCodeAt(i + 1) === 10) i++;
  }
  return text.length;
}

function regexEnd(text, i) {
  let inClass = false;
  for (i++; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c === 92) c = text.charCodeAt(++i);
    else if (c === 91) inClass = true;
    else if (c === 93) inClass = false;
    else if (c === 47 && !inClass) return nameEnd(text, i + 1);
    if (isLineEnd(c)) return -1;
  }
  return text.length;
}

const frame = (type, after, indent, outer) => ({
  type, after, indent: indent + 1, close: indent, empty: true, bare: true, going: false, nest: 0, ifs: null,
  key: type === OBJECT || type === CLASS, ternaries: 0, yield: outer?.yield ?? false, await: outer?.await ?? TOP_LEVEL,
  ownAwait: outer?.await ?? TOP_LEVEL, classes: null, binding: false, module: false, decorated: false, inCase: false,
  generator: false, async: false, cased: false, isFor: false, isAsync: false, fn: null, isDo: false, complete: false,
});

function jsUtf16(text) {
  const end = text.length;
  const out = [];
  let copied = 0;

  const stack = [];
  let braces = 0;
  let templates = 0;
  let f = frame(BLOCK, STATEMENT, -1);

  let operand = true;
  let start = true;
  let declaration = false;
  let complete = false;
  let prev = NONE;
  let fn = null;
  let head = null;
  let asyncArrow = false;
  let afterDo = false;

  let line = 0;
  let wantBreak = false;
  let wantSpace = false;
  let bodyNext = false;
  let blockNest = 0;
  let numberEnd = -1;
  let i = 0;
  let gap = 0;
  let breaks = 0;
  let rest = false;
  let newline = true;

  const holdsStatements = () => f.type === BLOCK || f.type === SWITCH;
  const indent = () => (f.type >= PAREN ? f.indent : f.indent + f.nest + (f.cased ? 1 : 0) + (f.going ? 1 : 0));

  function place(depth, added, closing = false) {
    if (templates || i === 0) return;
    let space;
    if (gap === 0) {
      if (text.startsWith("#!", i)) return;
      space = "";
    } else if (closing && f.empty) space = "";
    else if (breaks || added) {
      line = depth;
      space = breaks > 1 && !closing && !f.empty ? `\n${lineBreak(depth)}` : lineBreak(depth);
    } else {
      if (i === gap ? !wantSpace : i === gap + 1 && text.charCodeAt(gap) === 32) return;
      space = " ";
    }
    if (space === "" && i === gap) return;
    out.push(text.slice(copied, gap), space);
    copied = i;
  }

  function startStatement() {
    f.nest = 0;
    start = operand = true;
    f.going = f.binding = f.module = f.decorated = f.inCase = f.generator = f.async = false;
    f.ternaries = 0;
    f.classes = null;
    f.await = f.ownAwait;
    if (f.type === CLASS) f.key = true;
  }

  function startBody() {
    bodyNext = false;
    if (!holdsStatements()) return;
    f.nest++;
    f.going = false;
    wantBreak = true;
  }

  function endLine(starts) {
    if (bodyNext) startBody();
    if (!newline || starts === NEVER) return;
    if (f.type === CLASS && f.key) {
      if (prev !== STATIC && prev !== ACCESSOR && prev !== STAR) f.going = f.async = f.generator = false;
      return;
    }
    if (!holdsStatements() && f.type !== CLASS) return;
    if (fn || head || f.classes || prev === LET) return;
    const cut = prev === RETURN || prev === BREAK || prev === YIELD;
    if (cut || (starts === ALWAYS ? !operand : complete)) startStatement();
  }

  function pass(to, token, wantsOperand) {
    i = gap = to;
    breaks = 0;
    newline = false;
    prev = token;
    operand = wantsOperand;
    start = declaration = complete = asyncArrow = afterDo = wantBreak = wantSpace = bodyNext = false;
    head = null;
    f.going = true;
    f.empty = f.bare = false;
  }

  function passComment(to) {
    if (breaks) {
      const going = f.going && (operand || !holdsStatements());
      place(f.type >= PAREN ? f.indent : f.indent + f.nest + (f.cased ? 1 : 0) + (going ? 1 : 0), false);
    } else place(line, false);
    wantSpace = false;
    newline ||= LINE_END.test(text.slice(i, to));
    i = gap = to;
    breaks = 0;
    f.empty = false;
  }

  function open(next, to) {
    pass(to, OTHER, true);
    stack.push(f);
    f = next;
    if (f.type !== PAREN && f.type !== BRACKET) braces++;
  }

  function close() {
    const closed = f;
    if (f.type !== PAREN && f.type !== BRACKET) braces--;
    if (f.type === TEMPLATE) templates--;
    f = stack.pop();
    line = closed.close;
    return closed;
  }

  function openBrace() {
    bodyNext = false;
    endLine(ALWAYS);
    let next;
    const body = (after, { generator = false, async = false } = {}) => {
      next = frame(BLOCK, after, line, f);
      next.yield = generator;
      next.await = next.ownAwait = async;
    };
    const added = wantBreak && prev !== CASE_END;
    const isObject = !head && prev !== ARROW && prev !== SWITCH_HEAD_END && !start && !(f.classes && !operand) && !(f.type === CLASS && f.key);
    if (!isObject) wantSpace = true;
    place(isObject || !f.going ? indent() : line, added);
    if (isObject) {
      next = frame(OBJECT, VALUE, line, f);
      next.complete = f.module;
    } else if (head) {
      body(head.after, head);
      if (f.type === OBJECT) f.key = false;
    } else if (prev === ARROW) {
      body(VALUE, { async: asyncArrow });
      next.complete = true;
    } else if (f.classes && !operand) {
      next = frame(CLASS, f.classes.pop() ? STATEMENT : VALUE, line, f);
      if (!f.classes.length) f.classes = null;
    } else if (prev === SWITCH_HEAD_END) next = frame(SWITCH, STATEMENT, line, f);
    else if (start) {
      next = frame(BLOCK, STATEMENT, line, f);
      next.isDo = prev === DO;
    } else body(MEMBER);
    open(next, i + 1);
    start = next.type === BLOCK || next.type === SWITCH;
    wantBreak = true;
  }

  function closeBrace() {
    if (!braces) {
      wantSpace = false;
      place(0, wantBreak);
      pass(i + 1, OTHER, true);
      start = true;
      return;
    }
    while (f.type === PAREN || f.type === BRACKET) close();
    if (f.type === TEMPLATE) {
      close();
      return template(i + 1);
    }
    place(f.close, !f.bare || newline, true);
    const { after, isDo, complete: whole } = close();
    pass(i + 1, OTHER, false);
    if (after === VALUE) complete = whole;
    else {
      blockNest = f.nest;
      startStatement();
      wantBreak = true;
      prev = BLOCK_END;
      afterDo = isDo;
    }
  }

  function openParen() {
    endLine(EITHER);
    if (prev === IMPORT_WORD || prev === LET) wantSpace = false;
    place(indent(), wantBreak);
    const next = frame(PAREN, VALUE, line, f);
    if (fn) {
      next.after = PARAMS;
      next.fn = fn;
    } else if (f.key && !f.decorated) {
      next.after = PARAMS;
      next.fn = { after: f.type === CLASS ? MEMBER : VALUE, generator: f.generator, async: f.async && prev !== ASYNC };
    } else if (prev === CONTROL || prev === IF || prev === FOR || prev === WHILE) next.after = HEAD;
    else if (prev === DO_WHILE) next.after = STATEMENT;
    else if (prev === SWITCH_WORD) next.after = SWITCH_HEAD;
    next.isFor = prev === FOR;
    next.isAsync = prev === ASYNC && !newline;
    if (next.fn) {
      next.yield = next.fn.generator;
      next.await = next.ownAwait = next.fn.async;
    }
    fn = null;
    open(next, i + 1);
  }

  function closeParen() {
    wantSpace = false;
    if (f.type !== PAREN) {
      place(indent(), wantBreak);
      return pass(i + 1, OTHER, false);
    }
    place(f.close, false, true);
    const closed = close();
    pass(i + 1, OTHER, false);
    if (f.type === CLASS) f.decorated = false;
    if (closed.after === VALUE) asyncArrow = closed.isAsync;
    else if (closed.after === PARAMS) head = closed.fn;
    else if (closed.after === STATEMENT) {
      startStatement();
      wantBreak = true;
      prev = BLOCK_END;
      blockNest = -1;
    } else if (closed.after === SWITCH_HEAD) prev = SWITCH_HEAD_END;
    else start = operand = bodyNext = true;
  }

  function template(from) {
    for (let j = from; j < end; j++) {
      const c = text.charCodeAt(j);
      if (c === 92) j++;
      else if (c === 96) return pass(j + 1, NAME, false);
      else if (c === 36 && text.charCodeAt(j + 1) === 123) {
        open(frame(TEMPLATE, VALUE, line, f), j + 2);
        templates++;
        return;
      }
    }
    pass(end, NAME, false);
    rest = true;
  }

  function keyword(to, token) {
    pass(to, token, true);
    wantSpace = true;
  }

  function joiner(to, starts = NEVER) {
    endLine(starts);
    const joins = !operand;
    wantSpace ||= joins;
    place(indent(), wantBreak);
    pass(to, OTHER, true);
    wantSpace = joins;
  }

  function plain(to, starts, wantsOperand) {
    endLine(starts);
    place(indent(), wantBreak);
    pass(to, OTHER, wantsOperand);
  }

  function name(to) {
    let word = NAME;
    if (to - i <= LONGEST_WORD && text.charCodeAt(i) >= 97) word = WORDS.get(text.slice(i, to)) ?? NAME;
    if (prev === DOT) {
      place(indent(), wantBreak);
      return pass(to, NAME, false);
    }
    if (f.key) {
      endLine(ALWAYS);
      if (prev !== AT) f.decorated = false;
      place(indent(), wantBreak);
      if (word === ASYNC) f.async = true;
      return pass(to, word === ASYNC || word === STATIC || word === ACCESSOR ? word : NAME, false);
    }
    if (fn || prev === CLASS_WORD || prev === AT) word = NAME;

    if (word === IF && prev === ELSE) bodyNext = false;
    endLine(word === IN ? NEVER : ALWAYS);
    const before = prev;
    const starts = start;
    const inside = f.going || f.nest > 0;
    const declares = start || declaration;
    const sameLine = !newline;
    const isCase = starts && (word === CASE || word === DEFAULT);
    if (word === ELSE && starts && f.ifs?.length) f.nest = f.ifs.pop();
    const joins = before === BLOCK_END && ((word === ELSE && f.nest === blockNest) || word === CATCH || word === FINALLY || (word === WHILE && afterDo));
    const ofDo = word === WHILE && afterDo;
    if (joins || (!operand && (word === IN || (word === OF && f.isFor) || f.module))) wantSpace = true;
    if (i === numberEnd) wantSpace = false;
    place(isCase ? f.indent : indent(), wantBreak && !joins);

    switch (word) {
      case ASYNC:
        pass(to, ASYNC, false);
        declaration = declares;
        return;
      case AWAIT:
        if (before === FOR) return keyword(to, FOR);
        if (f.await === TOP_LEVEL) return pass(to, AWAIT, true);
        if (f.await) return keyword(to, OTHER);
        break;
      case YIELD:
        if (f.yield) return keyword(to, YIELD);
        break;
      case OF:
        if (f.isFor && !operand) return keyword(to, OTHER);
        break;
      case LET:
        if (starts && inside) break;
        pass(to, LET, false);
        f.binding = wantSpace = starts || f.isFor || before === EXPORT;
        f.module = false;
        return;
      case VAR:
        keyword(to, VAR);
        f.binding = true;
        f.module = false;
        return;
      case FUNCTION:
        pass(to, OTHER, false);
        wantSpace = true;
        fn = { after: declares ? STATEMENT : VALUE, generator: false, async: before === ASYNC && sameLine };
        return;
      case CLASS_WORD:
        pass(to, CLASS_WORD, false);
        (f.classes ??= []).push(declares || f.decorated);
        return;
      case WHILE:
        return keyword(to, ofDo ? DO_WHILE : WHILE);
      case IF:
        f.ifs ??= [];
        while (f.ifs.at(-1) >= f.nest) f.ifs.pop();
        f.ifs.push(f.nest);
        return keyword(to, IF);
      case CONTROL:
      case FOR:
      case SWITCH_WORD:
      case RETURN:
      case BREAK:
        return keyword(to, word);
      case CATCH:
      case ELSE:
      case FINALLY:
      case DO:
      case TRY:
        keyword(to, word === CATCH ? CONTROL : word);
        start = true;
        bodyNext = word === ELSE;
        return;
      case DEBUGGER:
        pass(to, OTHER, false);
        complete = true;
        return;
      case CASE:
        keyword(to, OTHER);
        f.inCase = starts;
        return;
      case DEFAULT:
        keyword(to, OTHER);
        if (before === EXPORT) {
          declaration = true;
          f.module = false;
        } else f.inCase = starts;
        return;
      case EXPORT:
        keyword(to, EXPORT);
        declaration = true;
        f.module = starts;
        return;
      case IMPORT:
        keyword(to, IMPORT_WORD);
        f.module = starts;
        return;
      case OPERATOR:
      case IN:
        return keyword(to, OTHER);
    }
    pass(to, NAME, false);
    complete = (before === BREAK && sameLine) || (f.binding && (before === VAR || before === LET || before === COMMA));
    asyncArrow = before === ASYNC && sameLine;
  }

  while (i < end && !rest) {
    let c = text.charCodeAt(i);
    while (isSpace(c)) {
      if (c === 10 || (c === 13 && text.charCodeAt(i + 1) !== 10)) breaks++;
      c = text.charCodeAt(++i);
    }
    if (i >= end) break;
    if (breaks) newline = true;
    if (isWideSpace(c)) {
      passComment(i + 1);
      continue;
    }
    const to = nameEnd(text, i);
    if (to > i && !isDigit(c)) {
      name(to);
      continue;
    }
    const next = text.charCodeAt(i + 1);
    switch (c) {
      case 123: openBrace(); break;
      case 125: closeBrace(); break;
      case 40: openParen(); break;
      case 41: closeParen(); break;
      case 91:
        endLine(EITHER);
        place(indent(), wantBreak);
        open(frame(BRACKET, VALUE, line, f), i + 1);
        break;
      case 93:
        wantSpace = false;
        if (f.type === BRACKET) {
          place(f.close, false, true);
          close();
          pass(i + 1, OTHER, false);
        } else plain(i + 1, NEVER, false);
        break;
      case 59: {
        const alone = breaks > 0 && gap > 0;
        if (alone) f.going = false;
        wantSpace = false;
        place(indent(), wantBreak && prev !== BLOCK_END && prev !== COMMA);
        pass(i + 1, OTHER, true);
        if (f.type === PAREN || f.type === BRACKET || f.type === TEMPLATE) {
          wantSpace = true;
          break;
        }
        startStatement();
        if (f.type === OBJECT) f.key = true;
        wantBreak = !alone;
        break;
      }
      case 44:
        wantSpace = false;
        plain(i + 1, NEVER, true);
        wantSpace = true;
        prev = COMMA;
        f.await = f.ownAwait;
        if (f.type === OBJECT) {
          f.key = wantBreak = true;
          f.going = f.generator = f.async = false;
        } else if (holdsStatements()) wantBreak = !f.inCase && !f.module;
        break;
      case 58: {
        const names = f.type === OBJECT && f.key;
        if (!names && f.ternaries) {
          f.ternaries--;
          joiner(i + 1);
          break;
        }
        wantSpace = false;
        plain(i + 1, NEVER, true);
        if (names) f.key = false;
        else if (holdsStatements()) {
          const { inCase, nest } = f;
          startStatement();
          if (!inCase) f.nest = nest;
          else {
            f.cased = f.type === SWITCH;
            wantBreak = true;
            prev = CASE_END;
          }
        } else break;
        wantSpace = true;
        break;
      }
      case 63:
        if (next === 46 && !isDigit(text.charCodeAt(i + 2))) {
          wantSpace = false;
          plain(i + 2, NEVER, false);
          prev = DOT;
        } else if (next === 63) joiner(joinerEnd(text, i));
        else {
          joiner(i + 1);
          f.ternaries++;
        }
        break;
      case 34:
      case 39:
        if (f.module && prev === NAME) wantSpace = true;
        plain(stringEnd(text, i), ALWAYS, false);
        complete = f.module;
        break;
      case 96:
        endLine(EITHER);
        place(indent(), wantBreak);
        template(i + 1);
        break;
      case 47: {
        if (next === 47) { passComment(lineEnd(text, i)); break; }
        if (next === 42) { passComment(past(text, "*/", i + 2)); break; }
        endLine(EITHER);
        if (!operand) { joiner(joinerEnd(text, i)); break; }
        if (prev === AWAIT) { place(indent(), wantBreak); rest = true; break; }
        const to = regexEnd(text, i);
        plain(to < 0 ? lineEnd(text, i) : to, NEVER, false);
        break;
      }
      case 46:
        if (isDigit(next)) {
          NUMBER.lastIndex = i;
          NUMBER.test(text);
          plain(NUMBER.lastIndex, ALWAYS, false);
          numberEnd = i;
        } else if (next === 46 && text.charCodeAt(i + 2) === 46) {
          plain(i + 3, NEVER, true);
          f.key = false;
        } else {
          wantSpace = false;
          plain(i + 1, NEVER, false);
          prev = DOT;
        }
        break;
      case 61:
        if (next === 62) {
          const isAsync = asyncArrow;
          joiner(i + 2);
          prev = ARROW;
          asyncArrow = isAsync;
          if (isAsync) f.await = true;
        } else {
          joiner(joinerEnd(text, i));
          f.key = false;
        }
        break;
      case 43:
      case 45:
        if (next !== c) joiner(joinerEnd(text, i), EITHER);
        else if (c === 45 && text.charCodeAt(i + 2) === 62) {
          if (newline) passComment(lineEnd(text, i));
          else {
            wantBreak = bodyNext = false;
            plain(i + 2, NEVER, operand);
          }
        } else plain(i + 2, ALWAYS, operand || newline);
        break;
      case 60:
        if (!text.startsWith("<!--", i)) joiner(joinerEnd(text, i));
        else {
          const to = lineEnd(text, i);
          if (!operand && /["'`/(){}[\]]/.test(text.slice(i, to))) {
            place(indent(), false);
            rest = true;
          } else passComment(to);
        }
        break;
      case 42: {
        const names = fn || f.key;
        if (!names && !operand) { joiner(joinerEnd(text, i)); break; }
        const module = prev === IMPORT_WORD || prev === EXPORT;
        if (fn || prev === YIELD) wantSpace = false;
        endLine(f.type === CLASS ? EITHER : NEVER);
        if (fn) fn.generator = true;
        else if (f.key) f.generator = true;
        place(indent(), wantBreak);
        pass(i + 1, names ? STAR : OTHER, !names);
        wantSpace = module;
        break;
      }
      case 33:
        if (next === 61) joiner(joinerEnd(text, i));
        else plain(i + 1, ALWAYS, true);
        break;
      case 126:
        plain(i + 1, ALWAYS, true);
        break;
      case 64: {
        const declares = start || declaration;
        plain(i + 1, ALWAYS, true);
        prev = AT;
        f.decorated = f.key || declares;
        break;
      }
      case 35: {
        if (i === 0 && next === 33) { passComment(lineEnd(text, i)); break; }
        const to = nameEnd(text, i + 1);
        plain(to, ALWAYS, false);
        break;
      }
      default:
        if (isDigit(c)) {
          NUMBER.lastIndex = i;
          NUMBER.test(text);
          plain(NUMBER.lastIndex, ALWAYS, false);
          numberEnd = i;
        } else if (c === 92) plain(i + 1, NEVER, true);
        else joiner(joinerEnd(text, i));
    }
  }
  out.push(text.slice(copied, templates || rest ? end : gap));
  return out.join("");
}

/** Byte-buffer JS layout: formats UTF-8 `src` into `{ out, length }` with zero intermediate string decoding. */
export function jsToBytes(src) {
  return new JsByteFormatter(src).run();
}

export function js(text) {
  if (!text) return "";
  if (text.length >= 512) {
    const src = encodeSafe(text);
    if (src) {
      const { out, length } = jsToBytes(src);
      return decodeBytes(out, length);
    }
  }
  return jsUtf16(text);
}
