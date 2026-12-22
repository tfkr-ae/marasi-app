// Lays out XML by its tags, comments and instructions. Whitespace is text to
// XML, so it changes only in an element that holds other elements and no
// text of its own. Any other element, and one with xml:space="preserve",
// stays as it is with all that is in it.
import { countBreaks, lineBreak } from "./lines.js";

const isSpace = (c) => c === 32 || c === 10 || c === 9 || c === 13;

const OPEN = 0; // a start tag
const CLOSE = 1; // an end tag
const EMPTY = 2; // an empty element's tag
const TEXT = 3; // text, or a CDATA section
const COMMENT = 4;
const OTHER = 5; // an instruction, the XML declaration or the document type

const NAME = /[^\s/>]+/y;
const NAME_START = /[^\s!-9;-@[-^`{-\x7f]/;
const KEEPS_SPACE = /\sxml:space\s*=\s*["']preserve["']/;

/** Where the first `mark` from `i` ends; the end of the text when there is none. */
function past(text, mark, i) {
  const at = text.indexOf(mark, i);
  return at < 0 ? text.length : at + mark.length;
}

/** Where the text at `i`, which can start with a `<`, ends. */
function textEnd(text, i) {
  const next = text.indexOf("<", i + 1);
  return next < 0 ? text.length : next;
}

/** Where the tag at `i` ends. A `>` in quotes doesn't end it. */
function tagEnd(text, i) {
  for (; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 62) return i + 1;
    if (c === 34 || c === 39) {
      i = text.indexOf(text[i], i + 1);
      if (i < 0) break;
    }
  }
  return text.length;
}

/** Where the document type at `i` ends, past the declarations in its brackets. */
function doctypeEnd(text, i) {
  const mark = /["'[\]>]|<!--|<\?/g;
  mark.lastIndex = i;
  let inside = false;
  for (let match; (match = mark.exec(text)); ) {
    const [found] = match;
    if (found === "[") inside = true;
    else if (found === "]") inside = false;
    else if (found === ">") {
      if (!inside) return mark.lastIndex;
    } else mark.lastIndex = past(text, found === "<!--" ? "-->" : found === "<?" ? "?>" : found, mark.lastIndex);
  }
  return text.length;
}

/**
 * The tokens of `text`, without the whitespace between them: their kinds,
 * where they start and end, and, for a start tag whose element stays as it
 * is, the index of the token after that element, or 0 for one to lay out;
 * for an end tag, the index of its start tag.
 * Null when all of the text must stay as it is.
 */
function read(text) {
  const kinds = [];
  const from = [];
  const to = [];
  const skipTo = [];
  const startOf = [];
  // The open elements: their start tags, their names, and whether they hold
  // an element, and text or space to keep.
  const starts = [];
  const names = [];
  const holdsElement = [];
  const keeps = [];
  const counts = new Map(); // how many of each name are open
  let i = 0;

  const nameAt = (at) => {
    NAME.lastIndex = at;
    return NAME.exec(text)?.[0];
  };
  /** Ends the innermost open element ahead of the token at `next`. */
  const close = (next) => {
    const name = names.pop();
    counts.set(name, counts.get(name) - 1);
    const staysAsIs = keeps.pop();
    skipTo[starts.pop()] = holdsElement.pop() && !staysAsIs ? 0 : next;
  };

  for (;;) {
    while (isSpace(text.charCodeAt(i))) i++;
    if (i >= text.length) break;
    const start = i;
    const index = kinds.length;
    let kind = OTHER;
    if (text.charCodeAt(i) !== 60) {
      kind = TEXT;
      i = textEnd(text, i);
    } else if (text.startsWith("<!--", i)) {
      kind = COMMENT;
      i = past(text, "-->", i + 4);
    } else if (text.startsWith("<![CDATA[", i)) {
      kind = TEXT;
      i = past(text, "]]>", i + 9);
    } else if (text.startsWith("<?", i)) i = past(text, "?>", i + 2);
    else if (text.startsWith("<!DOCTYPE", i)) {
      i = doctypeEnd(text, i);
      // It can say that an element keeps its space, which the element then doesn't.
      if (text.slice(start, i).includes("xml:space")) return null;
    } else if (text.startsWith("</", i)) {
      kind = CLOSE;
      const name = nameAt(i + 2);
      i = past(text, ">", i);
      // An end tag of nothing that is open closes nothing.
      if (counts.get(name)) {
        while (names.at(-1) !== name) close(index);
        startOf[index] = starts.at(-1);
        close(index + 1);
      } else kind = OTHER;
    } else if (NAME_START.test(text[i + 1] ?? "")) {
      i = tagEnd(text, i);
      if (starts.length) holdsElement[holdsElement.length - 1] = true;
      if (text.charCodeAt(i - 2) !== 47) {
        kind = OPEN;
        const name = nameAt(start + 1);
        counts.set(name, (counts.get(name) ?? 0) + 1);
        names.push(name);
        starts.push(index);
        holdsElement.push(false);
        keeps.push(KEEPS_SPACE.test(text.slice(start, i)));
      }
    } else {
      kind = TEXT;
      i = textEnd(text, i);
    }
    if (kind === TEXT && starts.length) keeps[keeps.length - 1] = true;
    kinds.push(kind);
    from.push(start);
    to.push(i);
  }
  while (starts.length) close(kinds.length);
  return { kinds, from, to, skipTo, startOf };
}

export function xml(text) {
  const tokens = read(text);
  if (!tokens) return text;
  const { kinds, from, to, skipTo, startOf } = tokens;
  const out = [];
  let copied = 0; // the text up to here is in `out`
  let depth = 0;
  const depths = []; // of the elements laid out, by their start tags
  let gap = 0; // where the whitespace ahead of the token starts
  let before = OTHER;

  for (let t = 0; t < kinds.length; ) {
    const kind = kinds[t];
    if (kind === CLOSE) depth = depths[startOf[t]];
    const start = from[t];
    const was = text.slice(gap, start);
    let space = was;
    if (t === 0 && kind !== TEXT) {
      // Ahead of an XML declaration, whitespace is an error.
      if (!text.startsWith("<?xml", start)) space = "";
    } else if (kind !== TEXT && before !== TEXT) {
      const breaks = countBreaks(was);
      // A comment stays on the line it is on.
      if (kind !== COMMENT || breaks || !was) space = breaks > 1 && kind !== CLOSE ? `\n${lineBreak(depth)}` : lineBreak(depth);
    }
    if (space !== was) {
      out.push(text.slice(copied, gap), space);
      copied = start;
    }
    if (kind === OPEN && !skipTo[t]) {
      depths[t] = depth++;
      t++;
      gap = to[t - 1];
    } else {
      const token = t;
      t = kind === OPEN ? skipTo[t] : t + 1;
      // What follows an element that stays as it is and never ends is part of it.
      const unended = kind === OPEN && t === kinds.length && startOf[t - 1] !== token;
      gap = unended ? text.length : to[t - 1];
    }
    before = kind;
  }
  out.push(text.slice(copied, gap));
  return out.join("");
}
