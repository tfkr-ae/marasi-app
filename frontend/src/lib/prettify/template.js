// Prettify for an Armory template, whose markers, actions and escapes
// (httpHighlight/armoryMarkers.js) stay as they are written.
//
// The formatters read the body as Marasi sends it. That depends on the
// payloads, so they lay it out twice: with each marker at its fallback, and
// with each as one name. Whitespace changes only where it does in both, which
// leaves alone, say, what a quote in a marker puts in a string. Next to a
// marker it only comes or goes beside a separator, so no payload can join
// what was apart, or be parted from what it was joined to.
import { ACTION, MARKER, findClosingMarker, isEscape, readEscapes, templatePieces } from "../httpHighlight/armoryMarkers.js";
import { byteLength, withLength } from "./contentLength.js";
import { FORMATTERS, canPrettify, keepBreaks } from "./formatters.js";
import { isFramed } from "./framing.js";
import { isSpace } from "./lines.js";
import { BODY, FALLBACKS, NAMES, compactJson, spaceMatters } from "./json.js";

const isBlank = (text) => !/[^\t-\r ]/.test(text);
const leading = (text) => /^[\t-\r ]*/.exec(text)[0];
const trailing = (text) => /[\t-\r ]*$/.exec(text)[0];
const hasBreak = (text) => /[\r\n]/.test(text);

// What stands for a payload that isn't known.
const NAME = "X";
const SEPARATORS = new Set(",:;[]{}()");

// An action that prints a string, such as `{{"a"}}`, `{{upper "a"}}` and
// `{{.Payload 0 "a" | upper}}`, one that prints nothing (a comment, a
// variable), and one that chooses, repeats or moves the text after it.
const PRINTS = /^\{\{(?:-\s)?\s*(?:(\.Payload)\s+\d+\s+|(\w+)\s+)?("(?:[^"\\\n]|\\.)*"|`[^`]*`)((?:\s*\|\s*\w+)*)\s*(?:\s-)?\}\}$/;
const PRINTS_NOTHING = /^\{\{(?:-\s)?\s*(?:\/\*|\$\w*\s*:?=)/;
const BRANCHES = /^\{\{(?:-\s)?\s*(?:if|with|range|define|block|template|else|end|break|continue)\b/;
const MAY_BRANCH = new RegExp(BRANCHES.source.slice(1));

// What the calls after a marker make of its fallback, as far as it matters to
// a formatter. The other, sha256, gives letters and digits.
const encoded = (kept) => (text) => text.replace(kept, NAME);
const bytes = (text) => [...new TextEncoder().encode(text)];
const CALLS = {
  upper: (text) => text.toUpperCase(),
  lower: (text) => text.toLowerCase(),
  reverse: (text) => [...text].reverse().join(""),
  trim: (text) => text.trim(),
  raw: (text) => text,
  base64: (text) => btoa(bytes(text).map((byte) => String.fromCharCode(byte)).join("")),
  hex: (text) => bytes(text).map((byte) => byte.toString(16).padStart(2, "0")).join(""),
  urlencode: encoded(/[^\w.~-]/g),
  pathescape: encoded(/[^\w.~$&+:=@-]/g),
};

const applyCalls = (text, names) => names.reduce((value, name) => CALLS[name]?.(value) ?? NAME, text);

/** The fallback of the marker `raw`, its calls applied. */
function readFallback(raw) {
  const closed = findClosingMarker(raw, 2);
  return applyCalls(readEscapes(raw.slice(2, closed - 2)), raw.slice(closed).match(/\w+/g) ?? []);
}

/** What the action `raw` prints with its own fallback, { text, fixed }, or a name when that can't be told. */
function readAction(raw) {
  const unknown = { text: NAME, fixed: false };
  if (raw.includes("@@")) return unknown;
  const action = readEscapes(raw);
  if (PRINTS_NOTHING.test(action)) return { text: "", fixed: false };
  const [, payload, call, string, pipes] = PRINTS.exec(action) ?? [];
  if (string === undefined) return unknown;
  try {
    // Go writes its strings as JSON does, for what is likely here.
    const text = string[0] === "`" ? string.slice(1, -1) : JSON.parse(string);
    return { text: applyCalls(text, [...(call ? [call] : []), ...(pipes.match(/\w+/g) ?? [])]), fixed: !payload };
  } catch {
    return unknown;
  }
}

/**
 * A piece with what the formatters read in its place: `name` where a payload
 * is only a name, and `fallback`. `fixed` when no payload changes it. Both
 * hold more than whitespace, so that the piece can be found again; `blank` is
 * the fallback that didn't.
 */
function readPiece(text, piece) {
  const { kind, from, to, open } = piece;
  const raw = text.slice(from, to);
  let fallback = NAME;
  let fixed = false;
  if (!open && kind === MARKER) fallback = readFallback(raw);
  else if (!open) ({ text: fallback, fixed } = readAction(raw));
  if (isBlank(fallback)) return { ...piece, name: NAME, fallback: NAME, fixed: false, blank: fallback };
  return { ...piece, name: fixed ? fallback : NAME, fallback, fixed, blank: null };
}

/** `text` as Marasi sends it, with each piece as `reading` gives it. */
function readAs(text, pieces, reading) {
  const out = [];
  let at = 0;
  for (const piece of pieces) {
    out.push(readEscapes(text.slice(at, piece.from)), reading(piece));
    at = piece.to;
  }
  out.push(readEscapes(text.slice(at)));
  return out.join("");
}

/** The whitespace for a gap that was `was` and that one reading has as `a`, the other as `b`. */
function agreed(was, a, b) {
  // A line break or a space goes only if both can do without it, and comes only if both can take it.
  const both = (has) => (has(was) ? has(a) || has(b) : has(a) && has(b));
  const some = both((space) => space !== "");
  const breaks = both(hasBreak);
  if (!some) return "";
  return [b, a].find((space) => space !== "" && hasBreak(space) === breaks) ?? (breaks ? "\n" : " ");
}

/** One reading's laid out text, `out`, walked along with the template: `at` is where in it. */
class Layout {
  constructor(out, reading) {
    this.out = out;
    this.reading = reading;
    this.at = 0;
    this.held = ""; // the whitespace that ends the last piece
  }
  /** Moves past the whitespace here and returns it, or null where the layout left `was` alone. */
  gap(was, piece) {
    const from = this.at;
    while (isSpace(this.out.charCodeAt(this.at))) this.at++;
    const space = this.out.slice(from, this.at);
    const before = this.held + was + (piece ? leading(piece[this.reading]) : "");
    this.held = "";
    return space === before ? null : space;
  }
  /** Moves past `piece`, whose own whitespace the layout may have changed. */
  pass(piece) {
    const text = piece[this.reading];
    for (let i = 0; i < text.length; i++) {
      if (isSpace(text.charCodeAt(i))) continue;
      while (isSpace(this.out.charCodeAt(this.at))) this.at++;
      if (this.out[this.at++] !== text[i]) return false;
    }
    this.held = trailing(text);
    return true;
  }
}

/** `text` with the whitespace that both `byName` and `byFallback` change; null when either changes more. */
function merge(text, pieces, byName, byFallback) {
  const layouts = [new Layout(byName, "name"), new Layout(byFallback, "fallback")];
  const [names, fallbacks] = layouts;
  const out = [];
  let copied = 0;
  let last = null; // the piece just passed
  let next = 0;
  for (let i = 0; ; ) {
    const from = i;
    while (isSpace(text.charCodeAt(i))) i++;
    const was = text.slice(from, i);
    const piece = pieces[next]?.from === i ? pieces[next] : null;
    const a = names.gap(was, piece);
    const b = fallbacks.gap(was, piece);
    if (a !== null && b !== null) {
      let space = agreed(was, a, b);
      const before = last ? last.name.at(-1) : text[from - 1];
      const ahead = piece ? piece.name[0] : text[i];
      const touches = (last && !last.fixed && ahead && !SEPARATORS.has(ahead)) || (piece && !piece.fixed && before && !SEPARATORS.has(before));
      if (touches && !was) space = "";
      // Together, `{{` would open an action, and `\\` be an escape.
      const joins = touches || (!last && ((before === "{" && (piece || ahead === "{")) || before === "\\"));
      if (joins && was && !space) space = " ";
      if (space !== was) {
        out.push(text.slice(copied, from), space);
        copied = i;
      }
    }
    if (i >= text.length) break;
    last = piece;
    if (piece) {
      if (!names.pass(piece) || !fallbacks.pass(piece)) return null;
      i = piece.to;
      next++;
      continue;
    }
    // On to the next whitespace, in the text or put in by a layout.
    const start = i;
    const stop = pieces[next]?.from ?? text.length;
    let { at: x } = names;
    let { at: y } = fallbacks;
    for (; i < stop; i++, x++, y++) {
      let c = text.charCodeAt(i);
      const escapes = c === 92 && isEscape(text, i);
      if (escapes) c = text.charCodeAt(i + 1);
      if (isSpace(c) || byName.charCodeAt(x) !== c || byFallback.charCodeAt(y) !== c) break;
      if (escapes) i++;
    }
    if (i === start) return null;
    names.at = x;
    fallbacks.at = y;
  }
  if (layouts.some((layout) => layout.at < layout.out.length)) return null;
  out.push(text.slice(copied));
  return out.join("");
}

/** Whether `changed` holds the same pieces as `text`, and still reads the same where one is blank. */
function readsTheSame(text, pieces, changed, change) {
  const after = templatePieces(changed);
  if (after.length !== pieces.length) return false;
  if (!pieces.every(({ from, to }, i) => text.slice(from, to) === changed.slice(after[i].from, after[i].to))) return false;
  // What a blank piece stands between can be one token, such as `\\` and `"`,
  // which neither reading shows.
  if (pieces.every(({ blank }) => blank === null)) return true;
  const own = ({ blank, fallback }) => blank ?? fallback;
  const moved = after.map((piece, i) => ({ ...pieces[i], from: piece.from, to: piece.to }));
  return change(readAs(text, pieces, own)) === change(readAs(changed, moved, own));
}

const isBranch = (text) => ({ kind, from, to }) => kind === ACTION && BRANCHES.test(text.slice(from, to));

/**
 * Whether an action in `text`, a template's body, chooses, repeats or moves
 * the text after it. A branch can hold half a string or tag, so what follows
 * has no one reading and the template stays as it is.
 */
const hasBranches = (text) => MAY_BRANCH.test(text) && templatePieces(text).some(isBranch(text));

/** `text`, a template's, as the formatters read it: its pieces and both readings. */
function readTemplate(text) {
  const pieces = templatePieces(text).map((piece) => readPiece(text, piece));
  const byName = readAs(text, pieces, (piece) => piece.name);
  return { pieces, byName, byFallback: readAs(text, pieces, (piece) => piece.fallback) };
}

/** Whether a template's body stays as it is, as `staysAsSent` (formatters.js) says of one without markers. */
const readingsStay = (text, { pieces, byName, byFallback }, format) =>
  format === "json"
    ? spaceMatters(byName, pieces.length ? NAMES : BODY) || spaceMatters(byFallback, FALLBACKS)
    : isFramed(byName) || isFramed(byFallback) || (pieces.length > 0 && isFramed(withDigits(text)));

/** The start of `text`, a template's body, with a digit for each marker and action: what it is if they are lengths. */
export const withDigits = (text) => {
  const start = text.slice(0, 4096);
  return readAs(start, templatePieces(start), () => "0");
};

/** `text` as `change`, a formatter, lays it out. `merge` checks that nothing but whitespace changes. */
function changeTemplate(text, format, change) {
  if (hasBranches(text)) return text;
  const reading = readTemplate(text);
  if (readingsStay(text, reading, format)) return text;
  const { pieces, byName, byFallback } = reading;
  const laidOut = change(byName);
  const out = merge(text, pieces, laidOut, byName === byFallback ? laidOut : change(byFallback));
  return out !== null && readsTheSame(text, pieces, out, change) ? out : text;
}

const LENGTH_FIELD = /^\s*(?:content-length|transfer-encoding)\s*:/i;

// What the calls make of a text, in as many bytes as Marasi's (its
// armory/templates.go). Go maps the case of one character to one other.
const eachCase = (change) => (text) =>
  Array.from(text, (char) => {
    const changed = change(char);
    return [...changed].length === 1 ? changed : char;
  }).join("");
const percent = (kept) => (text) => text.replace(kept, (char) => bytes(char).map(() => "%00").join(""));
const SIZED_CALLS = {
  ...CALLS,
  upper: eachCase((char) => char.toUpperCase()),
  lower: eachCase((char) => (char === "İ" ? "i" : char.toLowerCase())),
  sha256: () => "0".repeat(64),
  urlencode: (text) => percent(/[^\w.~ -]/gu)(text).replaceAll(" ", "+"),
  pathescape: percent(/[^\w.~$&+:=@-]/gu),
};
const UUID = /^\{\{\s*uuid\s*\}\}$/;

/** What Marasi puts in a piece's place when no payload does, or one as long. One it can't be told of counts as it is written. */
function sent(raw, { kind, open }) {
  const calls = (text, names) => names.reduce((value, name) => (SIZED_CALLS[name] ?? String)(value), text);
  if (open) return raw;
  if (kind === MARKER) {
    const closed = findClosingMarker(raw, 2);
    return calls(readEscapes(raw.slice(2, closed - 2)), raw.slice(closed).match(/\w+/g) ?? []);
  }
  if (UUID.test(raw)) return "0".repeat(36);
  const action = readEscapes(raw);
  const [, , call, string, pipes] = PRINTS.exec(action) ?? [];
  if (string === undefined || raw.includes("@@") || /^\{\{-|-\}\}$/.test(action)) return raw;
  try {
    const text = string[0] === "`" ? string.slice(1, -1).replaceAll("\r", "") : JSON.parse(string);
    return calls(text, [...(call ? [call] : []), ...(pipes.match(/\w+/g) ?? [])]);
  } catch {
    return raw;
  }
}

/** The bytes of a template's body as Marasi sends it with every payload at its fallback. */
export function fallbackLength(body) {
  let length = 0;
  let at = 0;
  for (const piece of templatePieces(body)) {
    length += byteLength(readEscapes(body.slice(at, piece.from))) + byteLength(sent(body.slice(piece.from, piece.to), piece));
    at = piece.to;
  }
  return length + byteLength(readEscapes(body.slice(at)));
}

/**
 * A template's `head` with its Content-Length kept right (contentLength.js)
 * when its body `before` becomes `after`, both with every payload at its
 * fallback: from one that is right for those, Marasi sets each request's own.
 * It stays when a marker or action in the head has a part in the field, adds
 * another, or goes on into the body.
 */
export function withTemplateLength(head, before, after) {
  if (hasBranches(head)) return head;
  const pieces = templatePieces(head);
  const inPieces = pieces.map(({ from, to }) => head.slice(from, to)).join("\n");
  if (/content-length|transfer-encoding|(?:\r\n?|\n){2}/i.test(inPieces)) return head;
  if (readTemplate(head).byFallback.split(/\r\n?|\n/).filter((line) => LENGTH_FIELD.test(line)).length !== 1) return head;
  return withLength(head, fallbackLength(before), fallbackLength(after));
}

/**
 * An Armory template's body laid out as `format`, or `text` itself when that
 * can't be done with every marker, action and escape as it is. JSON whose
 * whitespace could mean something stays as it is, as in any text to send.
 * `text` starts outside any marker or action.
 */
export const prettifyTemplate = (text, format) => (canPrettify(format) ? keepBreaks(text, changeTemplate(text, format, FORMATTERS[format])) : text);

/** A JSON template's body on one line again, by the same rules; any other format stays as it is. */
export const compactTemplate = (text, format) => (format === "json" ? keepBreaks(text, changeTemplate(text, format, compactJson)) : text);
