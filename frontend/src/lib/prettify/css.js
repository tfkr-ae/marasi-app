// Lays out CSS by its tokens (css-syntax-3). Whitespace can be a combinator
// or part of a value, so where there was some there still is, and it is only
// added where CSS ignores it: around braces and semicolons, in a selector
// around its combinators and after its commas, and in a declaration after its
// colon and commas and ahead of `!important`. Which of the two a statement is
// shows only at its end, so those places are filled in there, and not at all
// in one that is cut short. An at-rule's prelude, a selector's brackets and
// a custom property's value, which scripts can read, stay as they are.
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

/** Whether whitespace put at `i` would become part of the escape ahead of it. */
const endsInEscape = (text, i) => OPEN_ESCAPE.test(text.slice(Math.max(0, i - 16), i));

// A property's name. Specs differ on which other characters a name can have.
const PROPERTY = /^-?(?:[a-zA-Z_]|\\[^])[\x01-\x7f]*$/;
// Functions whose arguments are handed on as they are written, or may be: where
// a name with other characters starts depends on the spec, too.
const OPAQUE = /^(?:var|env|attr|if|inherit|expression)$|^--|[^\x01-\x7f]/i;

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
 * whitespace ahead of its `}`, which isn't part of it. Pushes the places
 * where a space can go after a comma onto `spaces`, if it is given; `name` is
 * where the name of the function that opens at `i` starts.
 */
function verbatimEnd(text, i, isValue, spaces, name = i) {
  const open = [];
  let opaque = 0; // how many brackets are open once one that can be read is
  let solid = i; // where the last token that isn't whitespace ends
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
  return Math.min(i, text.length);
}

// How much of a declaration has been read. A statement that can't be one is OTHER.
const START = 0, NAMED = 1, VALUE = 2, OTHER = 3;
// What whitespace may go in a gap once the statement ends.
const NONE = 0, COMMA = 1, IN_VALUE = 2, COMBINATOR = 3;

const NOTHING = {};
const CLOSING = { closing: true };

/** Whether the character at `i` is a combinator, not the start of `+1` or the end of `-->`. */
function isCombinator(text, i) {
  const c = text.charCodeAt(i);
  if (c === 126) return true; // ~
  if (c === 62) return text.charCodeAt(i - 1) !== 45 || text.charCodeAt(i - 2) !== 45; // >
  return c === 43 && !/[\d.]/.test(text[i + 1]); // +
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
  // an at-rule, and how much of a declaration it is.
  let going = false;
  let atRule = false;
  let part = START;
  let string = false; // the last token is a string
  let token = 0; // where the last token starts
  let slot = NONE; // the kind of gap that follows it
  // Where in `out` the gaps are that its end decides on.
  const commas = [];
  const inValue = [];
  const combinators = [];

  /** Writes the whitespace ahead of the token at `i`. */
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

  /** Puts a space in each of `gaps`. */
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
      // It stays on the line it is on.
      const wanted = wantBreak;
      const only = bare;
      place(depth + (going ? 1 : 0), false);
      pass(commentEnd(text, i));
      wantBreak = wanted;
      bare = only;
    } else if (c === 123) { // {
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
    } else if (c === 125 && depth > 0) { // }
      depth--;
      slot = NONE;
      if (part === VALUE) fill(inValue);
      place(depth, !bare && !(i === gap && endsInEscape(text, i)), CLOSING);
      pass(i + 1);
      endStatement();
    } else if (c === 59) { // ;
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
      if (c === 40 || c === 91) { // ( [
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
      pass(Math.min(to, end));
      slot = after;
      string = c === 34 || c === 39;
    }
  }

  // Without the line break that breaks it, a string or an escape would be whole.
  const broken = breaks && (string || text.charCodeAt(gap - 1) === 92);
  out.push(text.slice(copied, broken ? end : gap));
  return out.join("");
}
