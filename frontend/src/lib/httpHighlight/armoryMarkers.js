// How Marasi reads an Armory template (its armory/templates.go): `@@…@@`
// payload markers with their `.fn()` calls, the escapes `\\` and `\@`, and Go
// `text/template` actions. Marasi reads markers and escapes first, inside
// actions too, and Go then reads the actions of what that gives. No imports,
// so Prettify's worker can use it.

const BACKSLASH = 92, AT = 64;

const CHAIN_FUNCTIONS = new Set([
  "upper",
  "lower",
  "reverse",
  "trim",
  "base64",
  "hex",
  "sha256",
  "urlencode",
  "pathescape",
  "raw",
]);

const CALL = /\.(\w+)\(\)/y;

/** Whether an escape, `\\` or `\@`, starts at `i`. */
export const isEscape = (text, i) =>
  text.charCodeAt(i) === BACKSLASH && (text.charCodeAt(i + 1) === BACKSLASH || text.charCodeAt(i + 1) === AT);
const isMarker = (text, i) => text.charCodeAt(i) === AT && text.charCodeAt(i + 1) === AT;

/**
 * Finds the index just past the matching closing `@@` starting at `from`,
 * respecting `\\` and `\@` escapes. Returns -1 if unclosed.
 */
export function findClosingMarker(text, from) {
  const mark = /\\[\\@]|@@/g;
  mark.lastIndex = from;
  for (let match; (match = mark.exec(text)); ) if (match[0] === "@@") return mark.lastIndex;
  return -1;
}

/** Where the `.fn()` call at `i` ends; `i` when there is none that can follow a marker. */
export function functionCallEnd(text, i) {
  CALL.lastIndex = i;
  const match = CALL.exec(text);
  return match && CHAIN_FUNCTIONS.has(match[1]) ? CALL.lastIndex : i;
}

/** Where the marker that opens at `i` ends, its calls included, or -1 if unclosed. */
function markerEnd(text, i) {
  let end = findClosingMarker(text, i + 2);
  if (end < 0) return -1;
  for (let next; (next = functionCallEnd(text, end)) > end; ) end = next;
  return end;
}

/** Where the first `close` from `i` ends, past escapes and whole markers, or -1. */
function past(text, i, close) {
  const mark = new RegExp(`\\\\[\\\\@]|@@|${close}`, "g");
  mark.lastIndex = i;
  for (let match; (match = mark.exec(text)); ) {
    if (match[0] === "@@") {
      const end = markerEnd(text, match.index);
      if (end < 0) return -1;
      mark.lastIndex = end;
    } else if (match[0].charCodeAt(0) !== BACKSLASH) return mark.lastIndex;
  }
  return -1;
}

/** Where the Go string or rune whose opening quote is at `i` ends: at its line's end when it isn't closed, -1 on an unclosed marker. */
function quotedEnd(text, i) {
  const quote = text.charCodeAt(i++);
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c === quote) return i + 1;
    if (c === 10) return i;
    if (isMarker(text, i)) {
      i = markerEnd(text, i);
      if (i < 0) return -1;
    } else if (c !== BACKSLASH) i++;
    else if (text.charCodeAt(i + 1) === AT) i += 2;
    else {
      // The backslash Go reads, written as one or two, and what it escapes.
      i += text.charCodeAt(i + 1) === BACKSLASH ? 2 : 1;
      if (!isMarker(text, i)) i += isEscape(text, i) ? 2 : 1;
    }
  }
  return text.length;
}

/**
 * Finds the index just past the closing `}}` of a Go `text/template` action
 * starting right after `{{`, respecting double-quoted strings, rune literals,
 * backtick raw strings (e.g. `` {{`{{`}} ``), `/* ... *\/` comments, and
 * whole markers. Returns -1 if unclosed.
 */
export function findClosingTemplateAction(text, from) {
  for (let i = from; i >= 0 && i < text.length; ) {
    const c = text.charCodeAt(i);
    if (c === 34 /* " */ || c === 39 /* ' */) i = quotedEnd(text, i);
    else if (c === 96 /* ` */) i = past(text, i + 1, "`");
    else if (c === 47 /* / */ && text.charCodeAt(i + 1) === 42 /* * */) i = past(text, i + 2, "\\*/");
    else if (c === 125 /* } */ && text.charCodeAt(i + 1) === 125) return i + 2;
    else if (isMarker(text, i)) i = markerEnd(text, i);
    else i += isEscape(text, i) ? 2 : 1;
  }
  return -1;
}

/** A piece of a template: a marker with its calls, or an action. */
export const MARKER = "marker", ACTION = "action";

/**
 * The markers and actions of `text` that start ahead of `until`, in order,
 * each { kind, from, to }. One that never closes, which Marasi refuses, goes
 * up to the end, with `open` set.
 */
export function templatePieces(text, until = Infinity) {
  const pieces = [];
  const mark = /\\[\\@]|@@|\{\{/g;
  for (let match; (match = mark.exec(text)) && match.index < until; ) {
    const start = match.index;
    if (match[0].charCodeAt(0) === BACKSLASH) continue;
    const kind = match[0] === "@@" ? MARKER : ACTION;
    const to = kind === MARKER ? markerEnd(text, start) : findClosingTemplateAction(text, mark.lastIndex);
    if (to < 0) {
      pieces.push({ kind, from: start, to: text.length, open: true });
      break;
    }
    pieces.push({ kind, from: start, to });
    mark.lastIndex = to;
  }
  return pieces;
}

/** Text as Marasi writes it, its escapes read. */
export const readEscapes = (text) => text.replace(/\\([\\@])/g, "$1");
