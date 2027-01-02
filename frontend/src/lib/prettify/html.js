// Lays out HTML by its tags. A browser shows whitespace between two words or
// inline elements, but not at the edges of a block-level element, where a
// line of the page starts or ends. So it changes only there, with nothing
// but comments, elements that show nothing (`<script>`) and the tags of
// inline elements around a block between it and that edge. `<pre>` and its
// like stay as they are, and so do lines of text.
import { decodeBytes, encodeSafe, growBuffer, MAX_INDENT_BYTES } from "./bytes.js";
import { css } from "./css.js";
import { ATOM, BLOCK, CLOSE, COMMENT, EMPTY, END, HIDDEN, IGNORED, OPEN, RAW, TEXT, readHtml } from "./htmlTokens.js";
import { js } from "./js.js";
import { json, spaceMatters } from "./json.js";
import { countBreaksIn, lineBreak } from "./lines.js";

/** For each token, and the end, whether the whitespace ahead of it is at the edge of a line. */
function findEdges({ count, kinds, flags, owner, holds, tagless }) {
  const free = new Uint8Array(count + 1);
  const hasTagless = tagless.size > 0;
  let atEdge = true; // nothing shown since the last edge
  let waiting = new Int32Array(64);
  let wLen = 0;
  const around = []; // saved [atEdge, waitingCopy] for each open `<template>`

  for (let t = 0; t < count; t++) {
    const kind = kinds[t];
    const isTag = kind === OPEN || kind === CLOSE;
    const holdsBlock = isTag && holds[kind === OPEN ? t : owner[t]] !== 0;
    if (hasTagless && tagless.has(t)) {
      wLen = 0;
      atEdge = false;
    }
    if (atEdge) {
      free[t] = 1;
    } else {
      if (wLen >= waiting.length) {
        const next = new Int32Array(waiting.length * 2);
        next.set(waiting);
        waiting = next;
      }
      waiting[wLen++] = t;
    }

    if (kind === TEXT) {
      wLen = 0;
      atEdge = false;
    } else if (isTag && (flags[t] & HIDDEN)) {
      if (kind === OPEN) {
        around.push([atEdge, waiting.slice(0, wLen)]);
        wLen = 0;
        atEdge = true;
      } else {
        for (let k = 0; k < wLen; k++) free[waiting[k]] = 1;
        wLen = 0;
        if (around.length) {
          const prev = around.pop();
          atEdge = prev[0];
          const saved = prev[1];
          if (saved.length > waiting.length) waiting = new Int32Array(saved.length);
          waiting.set(saved);
          wLen = saved.length;
        } else {
          atEdge = false;
        }
      }
    } else if ((flags[t] & BLOCK) && kind !== END) {
      for (let k = 0; k < wLen; k++) free[waiting[k]] = 1;
      wLen = 0;
      atEdge = true;
    } else if ((flags[t] & ATOM) && isTag && holdsBlock) {
      if (kind === CLOSE) {
        for (let k = 0; k < wLen; k++) free[waiting[k]] = 1;
      }
      wLen = 0;
      atEdge = kind === OPEN;
    } else if ((isTag && !holdsBlock) || (kind === EMPTY && !(flags[t] & HIDDEN))) {
      wLen = 0;
      atEdge = false;
    }
  }
  if (hasTagless && tagless.has(count)) {
    wLen = 0;
  }
  for (let k = 0; k < wLen; k++) free[waiting[k]] = 1;
  free[count] = 1;
  return free;
}

const TYPE = /\s(?:type|language)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/i;
const JS_TYPE = /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript)|(?:java|j|ecma|live)script(?:1\.[0-5])?)$/;
const JSON_TYPE = /^(?:importmap|speculationrules|[^/]+\/(?:[^;]+\+)?json)$/;
const CSS_FORMAT = [css, "{", "}"];
const JS_FORMAT = [js, "{", "}"];
const JSON_FORMAT = [json, "[", "]"];

/** What lays out the content of the `<script>` or `<style>` whose start tag is `text[start..end)`, or null. */
function contentFormat(text, start, end) {
  const len = end - start;
  const c2 = text.charCodeAt(start + 2); // 'c'/'C' for <script>, 't'/'T' for <style>
  const isStyle = c2 === 116 || c2 === 84;
  // Fast path: bare `<script>` (8 chars) or `<style>` (7 chars) has no attributes.
  if (isStyle ? len === 7 : len === 8) return isStyle ? CSS_FORMAT : JS_FORMAT;
  const tag = text.slice(start, end);
  const match = TYPE.exec(tag);
  const type = (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim().toLowerCase();
  if (isStyle) return !type || type === "text/css" ? CSS_FORMAT : null;
  if (!type || JS_TYPE.test(type)) return JS_FORMAT;
  return JSON_TYPE.test(type.split(";")[0].trim()) ? JSON_FORMAT : null;
}

// What ends the element once whitespace follows it: `</style{` doesn't, and `</style {` does.
const ENDS_CONTENT = /<\/(?:script|style)/i;

function leadingLen(line) {
  let i = 0;
  const n = line.length;
  while (i < n) {
    const c = line.charCodeAt(i);
    if (c === 32 || (c >= 9 && c <= 13)) i++;
    else break;
  }
  return i;
}

function sameSolidFrom(a, i, b, j) {
  const aLen = a.length;
  const bLen = b.length;
  for (;;) {
    while (i < aLen && j < bLen) {
      const ca = a.charCodeAt(i);
      const cb = b.charCodeAt(j);
      if (ca === cb) {
        i++;
        j++;
        continue;
      }
      if (ca === 32 || (ca >= 9 && ca <= 13)) {
        i++;
        continue;
      }
      if (cb === 32 || (cb >= 9 && cb <= 13)) {
        j++;
        continue;
      }
      return false;
    }
    while (i < aLen && (a.charCodeAt(i) === 32 || (a.charCodeAt(i) >= 9 && a.charCodeAt(i) <= 13))) i++;
    while (j < bLen && (b.charCodeAt(j) === 32 || (b.charCodeAt(j) >= 9 && b.charCodeAt(j) <= 13))) j++;
    return i >= aLen && j >= bLen;
  }
}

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
  if (!plain.includes("\n")) return plain;
  const lines = plain.split("\n");
  let inside = format(`${open.repeat(level)}${code}${isCut ? "" : `\n${close.repeat(level)}`}`);
  let start = 0;
  let end = inside.length;
  const skip = () => {
    while (start < end) {
      const c = inside.charCodeAt(start);
      if (c === 32 || (c >= 9 && c <= 13)) start++;
      else break;
    }
  };
  for (let n = 0; n < level; n++, start++) skip();
  skip();
  if (!isCut) {
    for (let n = 0; n < level; n++) end = inside.lastIndexOf(close, end - 1);
    while (end > start) {
      const c = inside.charCodeAt(end - 1);
      if (c === 32 || (c >= 9 && c <= 13)) end--;
      else break;
    }
  }
  const insideLines = inside.slice(start, end).split("\n");
  if (insideLines.length !== lines.length) return plain;
  const indentation = lineBreak(level).slice(1);
  const indentLen = indentation.length;
  for (let n = 1; n < lines.length; n++) {
    const ln = lines[n];
    const inLn = insideLines[n];
    const ownLen = leadingLen(ln);
    const thereLen = leadingLen(inLn);
    if (!sameSolidFrom(ln, ownLen, inLn, thereLen)) return plain;
    if (thereLen === ownLen) {
      for (let k = 0; k < ownLen; k++) if (inLn.charCodeAt(k) !== ln.charCodeAt(k)) return plain;
    } else if (thereLen === indentLen + ownLen) {
      for (let k = 0; k < indentLen; k++) if (inLn.charCodeAt(k) !== indentation.charCodeAt(k)) return plain;
      for (let k = 0; k < ownLen; k++) if (inLn.charCodeAt(indentLen + k) !== ln.charCodeAt(k)) return plain;
      lines[n] = indentation + ln;
    } else {
      return plain;
    }
  }
  return lines.join("\n");
}

function equalsSlice(text, from, to, str) {
  const len = str.length;
  if (to - from !== len) return false;
  for (let k = 0; k < len; k++) if (text.charCodeAt(from + k) !== str.charCodeAt(k)) return false;
  return true;
}

function hasNonSpace(text) {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c !== 32 && (c < 9 || c > 13)) return true;
  }
  return false;
}

function hasBreak(text) {
  return text.includes("\n") || text.includes("\r");
}

function writeIndentBytes(out, w, d, extraBlank) {
  if (extraBlank) out[w++] = 10;
  const n = (d < MAX_INDENT_BYTES ? d : MAX_INDENT_BYTES) << 1;
  out[w++] = 10;
  const end = w + n;
  while (w < end) {
    out[w] = 32;
    out[w + 1] = 32;
    w += 2;
  }
  return w;
}

function equalsIndentBytes(src, from, to, d, extraBlank) {
  const n = (d < MAX_INDENT_BYTES ? d : MAX_INDENT_BYTES) << 1;
  const expected = (extraBlank ? 2 : 1) + n;
  if (to - from !== expected) return false;
  let p = from;
  if (extraBlank && src[p++] !== 10) return false;
  if (src[p++] !== 10) return false;
  while (p < to) if (src[p++] !== 32) return false;
  return true;
}

function countBreaksBytes(src, from, to) {
  let count = 0;
  for (let i = from; i < to; i++) {
    const c = src[i];
    if (c === 10) count++;
    else if (c === 13) {
      count++;
      if (i + 1 < to && src[i + 1] === 10) i++;
    }
  }
  return count;
}

function htmlEmitAscii(text, src, tokens, free, broken, rootBroken) {
  const { count, kinds, from, to, owner, content, fixed } = tokens;
  const n = src.length;
  let out = new Uint8Array(Math.max(256, n + (n >> 1)));
  let outCap = out.length;
  let w = 0;
  let copied = 0;
  const levels = new Int32Array(count);
  const hasRaw = content.size > 0;

  for (let t = 0; t <= count; t++) {
    const isEnd = t === count;
    const kind = isEnd ? -1 : kinds[t];
    const gap = t ? to[t - 1] : 0;
    const start = isEnd ? n : from[t];
    const around = isEnd ? -1 : owner[t];
    const closes = kind === CLOSE || kind === END;
    const level = around < 0 ? 0 : levels[around] + (closes ? 0 : 1);
    if (kind === OPEN) levels[t] = level;

    if (free[t] && !fixed[t]) {
      if (t === 0 || isEnd) {
        if (start > gap) {
          const len = gap - copied;
          if (len > 0) {
            if (w + len > outCap) { out = growBuffer(out, w, w + len); outCap = out.length; }
            if (len <= 128) { for (let p = copied; p < gap; p++) out[w++] = src[p]; }
            else { out.set(src.subarray(copied, gap), w); w += len; }
          }
          copied = start;
        }
      } else {
        const hasGap = start > gap;
        const breaks = hasGap ? countBreaksBytes(src, gap, start) : 0;
        const breaksHere = around < 0 ? rootBroken : broken[around] !== 0;
        const stays = !breaks && (hasGap ? kind === COMMENT : kind === IGNORED);
        if ((breaks || breaksHere) && !stays) {
          const extraBlank = breaks > 1 && !closes && kinds[t - 1] !== OPEN;
          if (!equalsIndentBytes(src, gap, start, level, extraBlank)) {
            const len = gap - copied;
            const need = len + 256;
            if (w + need > outCap) { out = growBuffer(out, w, w + need); outCap = out.length; }
            if (len > 0) {
              if (len <= 128) { for (let p = copied; p < gap; p++) out[w++] = src[p]; }
              else { out.set(src.subarray(copied, gap), w); w += len; }
            }
            w = writeIndentBytes(out, w, level, extraBlank);
            copied = start;
          }
        }
      }
    }

    if (!hasRaw || kind !== RAW || (fixed[t] && fixed[t + 1])) continue;
    const inside = content.get(t);
    if (!inside) continue;
    const format = contentFormat(text, start, inside[0]);
    if (!format) continue;
    const code = text.slice(inside[0], inside[1]);
    if (!hasNonSpace(code) || (code.includes("<!--") && /<script/i.test(code))) continue;
    if (format[0] === json && spaceMatters(code)) continue;
    const isCut = inside[1] === n;
    if (format[0] === css && css(`${code} `).endsWith(" ")) continue;
    const pretty = nested(code, format, level + 1, isCut);
    if ((code.includes("</") && ENDS_CONTENT.test(code)) || (pretty.includes("</") && ENDS_CONTENT.test(pretty))) continue;
    if (!hasBreak(pretty) && !hasBreak(code)) continue;
    const replacement = `${lineBreak(level + 1)}${pretty}${isCut ? "" : lineBreak(level)}`;
    if (equalsSlice(text, inside[0], inside[1], replacement)) continue;
    const preLen = inside[0] - copied;
    const rLen = replacement.length;
    if (w + preLen + rLen > outCap) { out = growBuffer(out, w, w + preLen + rLen); outCap = out.length; }
    if (preLen > 0) {
      if (preLen <= 128) { for (let p = copied; p < inside[0]; p++) out[w++] = src[p]; }
      else { out.set(src.subarray(copied, inside[0]), w); w += preLen; }
    }
    for (let k = 0; k < rLen; k++) out[w++] = replacement.charCodeAt(k);
    copied = inside[1];
  }
  if (copied === 0) return null;
  const tailLen = n - copied;
  if (tailLen > 0) {
    if (w + tailLen > outCap) { out = growBuffer(out, w, w + tailLen); outCap = out.length; }
    out.set(src.subarray(copied, n), w);
    w += tailLen;
  }
  return { out, length: w };
}

/**
 * Byte-buffer HTML layout for pure-ASCII inputs (`src.length === text.length`).
 * Returns `{ out, length }`, or null when unchanged (caller returns `text`).
 */
export function htmlAsciiToBytes(text, src) {
  const tokens = readHtml(text);
  const { count, kinds, flags, owner, holds, rootHolds } = tokens;
  const free = findEdges(tokens);
  const broken = holds.slice(0, count);
  let rootBroken = rootHolds;
  for (let t = 0; t < count; t++) {
    if (!(flags[t] & HIDDEN) || kinds[t] === CLOSE || !(free[t] || free[t + 1])) continue;
    if (owner[t] < 0) rootBroken = true;
    else broken[owner[t]] = 1;
  }
  return htmlEmitAscii(text, src, tokens, free, broken, rootBroken);
}

export function html(text) {
  if (text.length >= 4096) {
    const src = encodeSafe(text);
    if (src && src.length === text.length) {
      const formatted = htmlAsciiToBytes(text, src);
      return formatted === null ? text : decodeBytes(formatted.out, formatted.length);
    }
  }
  const tokens = readHtml(text);
  const { count, kinds, from, to, flags, owner, holds, content, fixed, rootHolds } = tokens;
  const free = findEdges(tokens);
  // The elements whose content gets lines of its own.
  const broken = holds.slice(0, count);
  let rootBroken = rootHolds;
  for (let t = 0; t < count; t++) {
    // In running text, a script takes no line of its own.
    if (!(flags[t] & HIDDEN) || kinds[t] === CLOSE || !(free[t] || free[t + 1])) continue;
    if (owner[t] < 0) rootBroken = true;
    else broken[owner[t]] = 1;
  }

  const out = [];
  let copied = 0; // the text up to here is in `out`
  const levels = new Int32Array(count);
  const hasRaw = content.size > 0;
  const write = (gFrom, gTo, space) => {
    if (equalsSlice(text, gFrom, gTo, space)) return;
    if (gFrom > copied) out.push(text.slice(copied, gFrom));
    if (space) out.push(space);
    copied = gTo;
  };

  for (let t = 0; t <= count; t++) {
    const isEnd = t === count;
    const kind = isEnd ? -1 : kinds[t];
    const gap = t ? to[t - 1] : 0;
    const start = isEnd ? text.length : from[t];
    const around = isEnd ? -1 : owner[t];
    const closes = kind === CLOSE || kind === END;
    const level = around < 0 ? 0 : levels[around] + (closes ? 0 : 1);
    if (kind === OPEN) levels[t] = level;

    if (free[t] && !fixed[t]) {
      if (t === 0 || isEnd) {
        if (start > gap) write(gap, start, "");
      } else {
        const hasGap = start > gap;
        const breaks = hasGap ? countBreaksIn(text, gap, start) : 0;
        const breaksHere = around < 0 ? rootBroken : broken[around] !== 0;
        // A comment stays on the line it is on, and so does a tag that does nothing.
        const stays = !breaks && (hasGap ? kind === COMMENT : kind === IGNORED);
        if ((breaks || breaksHere) && !stays) {
          const target = breaks > 1 && !closes && kinds[t - 1] !== OPEN ? `\n${lineBreak(level)}` : lineBreak(level);
          write(gap, start, target);
        }
      }
    }

    if (!hasRaw || kind !== RAW || (fixed[t] && fixed[t + 1])) continue;
    const inside = content.get(t);
    if (!inside) continue;
    const format = contentFormat(text, start, inside[0]);
    if (!format) continue;
    const code = text.slice(inside[0], inside[1]);
    // Where these are, a script's end depends on every character of it.
    if (!hasNonSpace(code) || (code.includes("<!--") && /<script/i.test(code))) continue;
    // The page is also laid out to be sent.
    if (format[0] === json && spaceMatters(code)) continue;
    const isCut = inside[1] === text.length;
    // Whitespace after it would end up in a string or comment, and break the string.
    if (format[0] === css && css(`${code} `).endsWith(" ")) continue;
    const pretty = nested(code, format, level + 1, isCut);
    if ((code.includes("</") && ENDS_CONTENT.test(code)) || (pretty.includes("</") && ENDS_CONTENT.test(pretty))) continue;
    if (!hasBreak(pretty) && !hasBreak(code)) continue;
    write(inside[0], inside[1], `${lineBreak(level + 1)}${pretty}${isCut ? "" : lineBreak(level)}`);
  }
  if (copied === 0) return text;
  if (copied < text.length) out.push(text.slice(copied));
  return out.join("");
}
