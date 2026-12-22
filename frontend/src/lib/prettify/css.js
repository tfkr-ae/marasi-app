// Lays out CSS by its tokens (css-syntax-3). Whitespace can be a combinator
// or part of a value, so where there was some there still is, and none is
// added except after `{`, `;` and `}`, ahead of `}`, and after the commas of a
// selector list. What is inside brackets, and a custom property's value,
// which scripts can read, stays as it is.
import { lineBreak } from "./lines.js";

const isLineEnd = (c) => c === 10 || c === 12 || c === 13;
const isSpace = (c) => c === 32 || c === 9 || isLineEnd(c);

// The whitespace after a hexadecimal escape belongs to it.
const NAME = /[#@]?(?:[-\w\0\u0080-\uffff]|\\(?:[0-9a-fA-F]{1,6}(?:\r\n|[ \t\n\r\f])?|[^\n\r\f0-9a-fA-F]))+/y;
const ESCAPE = /\\(?:([0-9a-fA-F]{1,6})(?:\r\n|[ \t\n\r\f])?|([^]))/g;

// What a backslash escapes in a string: a line break, too.
const IN_STRING = /[0-9a-fA-F]{1,6}(?:\r\n|[ \t\n\r\f])?|\r\n|[^]/y;
// A hexadecimal escape that whitespace put after it would become part of.
const OPEN_ESCAPE = /(?:^|[^\\])(?:\\\\)*\\[0-9a-fA-F]{1,6}$/;

/** A name without its escapes. */
const unescaped = (name) =>
  name.includes("\\")
    ? name.replace(ESCAPE, (_, hex, char) => char ?? String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)))
    : name;

function nameEnd(text, i) {
  NAME.lastIndex = i;
  return NAME.test(text) ? NAME.lastIndex : i;
}

/** Where the string at `i` ends; at its line's end when it isn't closed. */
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

function commentEnd(text, i) {
  const at = text.indexOf("*/", i + 2);
  return at < 0 ? text.length : at + 2;
}

const isComment = (text, i) => text.charCodeAt(i) === 47 && text.charCodeAt(i + 1) === 42;

/** Where the unquoted address whose `url(` ends at `i` ends, or -1 when it is quoted. */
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

/** Where the token at `i` ends. An unquoted `url()` is one token. */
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

/**
 * Where the text from `i` that stays as it is ends: with the bracket that is
 * open at `i`, or, for a custom property's value, ahead of its `;`, or of the
 * whitespace ahead of its `}`, which isn't part of it.
 */
function verbatimEnd(text, i, isValue) {
  const open = [];
  let solid = i; // where the last token that isn't whitespace ends
  while (i < text.length) {
    const char = text[i];
    if (isValue && !open.length && (char === ";" || char === "}")) return char === ";" ? i : solid;
    if (CLOSERS[char]) open.push(CLOSERS[char]);
    else if (char === open.at(-1)) {
      open.pop();
      if (!isValue && !open.length) return i + 1;
    }
    i = tokenEnd(text, i);
    if (!isSpace(char.charCodeAt(0))) solid = i;
  }
  return Math.min(i, text.length);
}

export function css(text) {
  const end = text.length;
  const out = [];
  let copied = 0; // the text up to here is in `out`
  let depth = 0;
  let i = 0;
  let gap = 0; // where the whitespace ahead of `i` starts
  let breaks = 0; // the line breaks in it
  let wantBreak = false; // ahead of the next token
  let empty = false; // nothing since the last `{`
  let bare = false; // nothing but comments since the last `{`
  // The rule or declaration being read: whether it has started, whether it is
  // an at-rule, and where in `out` the whitespace after its commas is.
  let going = false;
  let string = false; // the last token is a string
  let atRule = false;
  let afterComma = false;
  const commas = [];

  /** Writes the whitespace ahead of the token at `i`. */
  function place(level, added, closing = false) {
    let space;
    if (gap === 0 || (closing && empty)) space = "";
    else if (breaks || added) space = breaks > 1 && !closing && !empty ? `\n${lineBreak(level)}` : lineBreak(level);
    else space = i > gap ? " " : "";
    if (afterComma) commas.push(out.length + 1);
    else if (space === text.slice(gap, i)) return;
    out.push(text.slice(copied, gap), space);
    copied = i;
  }

  function pass(to) {
    i = gap = to;
    breaks = 0;
    wantBreak = afterComma = empty = bare = string = false;
  }

  function endStatement() {
    going = atRule = false;
    commas.length = 0;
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
      // It stays on the line it is on.
      const wanted = wantBreak;
      const only = bare;
      place(depth + (going ? 1 : 0), false);
      pass(commentEnd(text, i));
      wantBreak = wanted;
      bare = only;
    } else if (c === 123) { // {
      place(depth, wantBreak);
      if (!atRule) for (const at of commas) out[at] = lineBreak(depth);
      pass(i + 1);
      endStatement();
      depth++;
      empty = bare = true;
    } else if (c === 125 && depth > 0) { // }
      depth--;
      const escape = i === gap && OPEN_ESCAPE.test(text.slice(Math.max(0, i - 16), i));
      place(depth, !bare && !escape, true);
      pass(i + 1);
      endStatement();
    } else if (c === 59) { // ;
      place(depth, wantBreak);
      pass(i + 1);
      endStatement();
    } else {
      place(depth + (going ? 1 : 0), wantBreak);
      const starts = !going;
      going = true;
      if (c === 40 || c === 91) { // ( [
        pass(verbatimEnd(text, i, false));
        continue;
      }
      if (starts) atRule = c === 64;
      const to = tokenEnd(text, i);
      if (starts && depth > 0 && (c === 45 || c === 92) && unescaped(text.slice(i, to)).startsWith("--")) {
        let colon = to;
        while (isSpace(text.charCodeAt(colon)) || isComment(text, colon)) colon = isComment(text, colon) ? commentEnd(text, colon) : colon + 1;
        if (text.charCodeAt(colon) === 58) {
          pass(verbatimEnd(text, colon + 1, true));
          continue;
        }
      }
      pass(Math.min(to, end));
      afterComma = c === 44;
      string = c === 34 || c === 39;
    }
  }

  // Without the line break that breaks it, a string or an escape would be whole.
  const broken = breaks && (string || text.charCodeAt(gap - 1) === 92);
  out.push(text.slice(copied, broken ? end : gap));
  return out.join("");
}
