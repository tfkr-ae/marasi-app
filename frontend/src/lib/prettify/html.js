// Lays out HTML by its tags. A browser shows whitespace between two words or
// inline elements, but not at the edges of a block-level element, where a
// line of the page starts or ends. So it changes only there, with nothing
// but comments, elements that show nothing (`<script>`) and the tags of
// inline elements around a block between it and that edge. `<pre>` and its
// like stay as they are, and so do lines of text.
import { css } from "./css.js";
import { ATOM, BLOCK, CLOSE, COMMENT, EMPTY, END, HIDDEN, IGNORED, OPEN, RAW, TEXT, readHtml } from "./htmlTokens.js";
import { js } from "./js.js";
import { json, spaceMatters } from "./json.js";
import { countBreaks, lineBreak } from "./lines.js";

/** For each token, and the end, whether the whitespace ahead of it is at the edge of a line. */
function findEdges({ kinds, flags, owner, holds, tagless }) {
  const free = new Array(kinds.length + 1).fill(false);
  let atEdge = true; // nothing shown since the last edge
  let waiting = []; // the tokens since what was last shown, which an edge would free
  const around = []; // both, of what is around each open `<template>`

  const edge = () => {
    for (const t of waiting) free[t] = true;
    waiting = [];
    atEdge = true;
  };
  const shown = () => {
    waiting = [];
    atEdge = false;
  };
  for (let t = 0; t < kinds.length; t++) {
    const kind = kinds[t];
    const isTag = kind === OPEN || kind === CLOSE;
    const holdsBlock = isTag && holds[kind === OPEN ? t : owner[t]];
    if (tagless.has(t)) shown();
    if (atEdge) free[t] = true;
    else waiting.push(t);

    if (kind === TEXT) shown();
    else if (isTag && flags[t] & HIDDEN) {
      if (kind === OPEN) {
        around.push([atEdge, waiting]);
        waiting = [];
        atEdge = true;
      } else {
        edge();
        [atEdge, waiting] = around.pop() ?? [false, []];
      }
    } else if (flags[t] & BLOCK && kind !== END) edge();
    else if (flags[t] & ATOM && isTag && holdsBlock) {
      if (kind === CLOSE) edge();
      shown();
      atEdge = kind === OPEN;
    } else if ((isTag && !holdsBlock) || (kind === EMPTY && !(flags[t] & HIDDEN))) shown();
  }
  if (tagless.has(kinds.length)) shown();
  waiting.push(kinds.length);
  edge();
  return free;
}

const TYPE = /\s(?:type|language)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/i;
const JS_TYPE = /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript)|(?:java|j|ecma|live)script(?:1\.[0-5])?)$/;
const JSON_TYPE = /^(?:importmap|speculationrules|[^/]+\/(?:[^;]+\+)?json)$/;

/** What lays out the content of the `<script>` or `<style>` whose start tag is `tag`, and the bracket it nests in, or null. */
function contentFormat(tag) {
  const match = TYPE.exec(tag);
  const type = (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim().toLowerCase();
  if (/^<style/i.test(tag)) return !type || type === "text/css" ? [css, "{", "}"] : null;
  if (!type || JS_TYPE.test(type)) return [js, "{", "}"];
  return JSON_TYPE.test(type.split(";")[0].trim()) ? [json, "[", "]"] : null;
}

// What ends the element once whitespace follows it: `</style{` doesn't, and `</style {` does.
const ENDS_CONTENT = /<\/(?:script|style)/i;

const solid = (text) => text.replace(/[\t-\r ]+/g, "");
const trimmed = (text) => text.replace(/^[\t-\r ]+|[\t-\r ]+$/g, "");

/**
 * `code` laid out by `format` at `level`. Only the formatter knows which line
 * breaks are inside a string or comment and can't be indented. So it lays the
 * code out twice, once inside that many brackets, and each line gets the
 * indentation it has there. The rest comes from the code by itself, since
 * some reads differently inside brackets. Code cut short (`isCut`) gets no
 * closing ones, which could end up in a string.
 */
function nested(code, [format, open, close], level, isCut) {
  const plain = format(code);
  const lines = plain.split("\n");
  if (lines.length === 1) return plain;
  let inside = format(`${open.repeat(level)}${code}${isCut ? "" : `\n${close.repeat(level)}`}`);
  let start = 0;
  let end = inside.length;
  const skip = () => {
    while (/[\t-\r ]/.test(inside[start] ?? "")) start++;
  };
  for (let n = 0; n < level; n++, start++) skip();
  skip();
  if (!isCut) {
    for (let n = 0; n < level; n++) end = inside.lastIndexOf(close, end - 1);
    while (end > start && /[\t-\r ]/.test(inside[end - 1])) end--;
  }
  inside = inside.slice(start, end).split("\n");
  if (inside.length !== lines.length) return plain;
  const indentation = lineBreak(level).slice(1);
  const leading = (line) => /^[\t-\r ]*/.exec(line)[0];
  for (let n = 1; n < lines.length; n++) {
    const own = leading(lines[n]);
    const there = leading(inside[n]);
    if (solid(lines[n]) !== solid(inside[n]) || (there !== own && there !== indentation + own)) return plain;
    lines[n] = there + lines[n].slice(own.length);
  }
  return lines.join("\n");
}

export function html(text) {
  const tokens = readHtml(text);
  const { kinds, from, to, flags, owner, holds, content, fixed, rootHolds } = tokens;
  const free = findEdges(tokens);
  // The elements whose content gets lines of its own.
  const broken = holds.slice();
  let rootBroken = rootHolds;
  for (let t = 0; t < kinds.length; t++) {
    // In running text, a script takes no line of its own.
    if (!(flags[t] & HIDDEN) || kinds[t] === CLOSE || !(free[t] || free[t + 1])) continue;
    if (owner[t] < 0) rootBroken = true;
    else broken[owner[t]] = true;
  }

  const out = [];
  let copied = 0; // the text up to here is in `out`
  const levels = [];
  const write = (from, to, space) => {
    if (text.slice(from, to) === space) return;
    out.push(text.slice(copied, from), space);
    copied = to;
  };

  for (let t = 0; t <= kinds.length; t++) {
    const kind = kinds[t];
    const isEnd = t === kinds.length;
    const gap = t ? to[t - 1] : 0;
    const start = isEnd ? text.length : from[t];
    const around = isEnd ? -1 : owner[t];
    const closes = kind === CLOSE || kind === END;
    const level = around < 0 ? 0 : levels[around] + (closes ? 0 : 1);
    if (kind === OPEN) levels[t] = level;

    if (free[t] && !fixed[t]) {
      if (t === 0 || isEnd) write(gap, start, "");
      else {
        const was = text.slice(gap, start);
        const breaks = countBreaks(was);
        const breaksHere = around < 0 ? rootBroken : broken[around];
        // A comment stays on the line it is on, and so does a tag that does nothing.
        const stays = !breaks && (was ? kind === COMMENT : kind === IGNORED);
        if ((breaks || breaksHere) && !stays) write(gap, start, breaks > 1 && !closes && kinds[t - 1] !== OPEN ? `\n${lineBreak(level)}` : lineBreak(level));
      }
    }

    const inside = kind === RAW && !(fixed[t] && fixed[t + 1]) && content.get(t);
    const format = inside && contentFormat(text.slice(start, inside[0]));
    if (!format) continue;
    const code = text.slice(...inside);
    // Where these are, a script's end depends on every character of it.
    if (!trimmed(code) || (code.includes("<!--") && /<script/i.test(code))) continue;
    // The page is also laid out to be sent.
    if (format[0] === json && spaceMatters(code)) continue;
    const isCut = inside[1] === text.length;
    // Whitespace after it would end up in a string or comment, and break the string.
    if (format[0] === css && css(`${code} `).endsWith(" ")) continue;
    const pretty = nested(code, format, level + 1, isCut);
    if (ENDS_CONTENT.test(code) || ENDS_CONTENT.test(pretty)) continue;
    if (!/[\r\n]/.test(pretty) && !/[\r\n]/.test(code)) continue;
    write(...inside, `${lineBreak(level + 1)}${pretty}${isCut ? "" : lineBreak(level)}`);
  }
  out.push(text.slice(copied));
  return out.join("");
}
