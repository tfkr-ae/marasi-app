// Prettify's formatters: each turns a body into the same body laid out on
// indented lines. They run in a web worker (worker.js); the app asks for them
// through client.js.
import { decodeBytes, encodeSafe } from "./bytes.js";
import { css, cssToBytes } from "./css.js";
import { showHtmlReferences, showJsonEscapes, showXmlReferences } from "./escapes.js";
import { form } from "./form.js";
import { isFramed } from "./framing.js";
import { html, htmlAsciiToBytes } from "./html.js";
import { js, jsToBytes } from "./js.js";
import { compactJson, json, jsonToBytes, ndjson, spaceMatters } from "./json.js";
import { lua } from "./lua.js";
import { xml, xmlToBytes } from "./xml.js";

/**
 * The formatters by the body format they handle, as `resolveBodyFormat` names
 * it (httpHighlight/resolveBody.js). Each takes the body's text and returns
 * it with only ASCII whitespace between tokens added or removed. Text that is
 * cut short or invalid is laid out as far as it can be read.
 */
export const FORMATTERS = { json, ndjson, form, js, css, xml, html, lua };

/** Whether a body of this format can be prettified. */
export const canPrettify = (format) => Object.hasOwn(FORMATTERS, format ?? "");

const WS_BYTE = new Uint8Array(256);
WS_BYTE[9] = WS_BYTE[10] = WS_BYTE[11] = WS_BYTE[12] = WS_BYTE[13] = WS_BYTE[32] = 1;

function sameButSpaceBytes(ba, bb) {
  const aLen = ba.length;
  const bLen = bb.length;
  const aLim = aLen - 4;
  const bLim = bLen - 4;
  const dva = new DataView(ba.buffer, ba.byteOffset, aLen);
  const dvb = new DataView(bb.buffer, bb.byteOffset, bLen);
  let i = 0;
  let j = 0;
  for (;;) {
    while (i <= aLim && j <= bLim) {
      const diff = dva.getUint32(i, true) ^ dvb.getUint32(j, true);
      if (diff !== 0) {
        const match = (Math.clz32(diff & -diff) ^ 31) >> 3;
        i += match;
        j += match;
        break;
      }
      i += 4;
      j += 4;
    }
    if (i > aLim || j > bLim) {
      while (i < aLen && j < bLen && ba[i] === bb[j]) {
        i++;
        j++;
      }
    }
    if (i >= aLen || j >= bLen) break;
    const cb = bb[j];
    if (cb <= 32 && WS_BYTE[cb]) {
      j++;
      while (j <= bLim && dvb.getUint32(j, true) === 0x20202020) j += 4;
      while (j < bLen && WS_BYTE[bb[j]]) j++;
      if (j >= bLen) break;
      if (ba[i] === bb[j]) continue;
    }
    const ca = ba[i];
    if (ca <= 32 && WS_BYTE[ca]) {
      i++;
      while (i < aLen && WS_BYTE[ba[i]]) i++;
      if (i >= aLen) break;
      if (ba[i] === bb[j]) continue;
    }
    return false;
  }
  while (i < aLen) if (!WS_BYTE[ba[i++]]) return false;
  while (j < bLen) if (!WS_BYTE[bb[j++]]) return false;
  return true;
}

/** Whether two texts are the same apart from their ASCII whitespace. */
function sameButSpace(a, b) {
  if (a === b) return true;
  if (a.length >= 4096) {
    const ba = encodeSafe(a);
    if (ba) {
      const bb = encodeSafe(b);
      if (bb) return sameButSpaceBytes(ba, bb);
    }
  }
  const aLen = a.length;
  const bLen = b.length;
  let i = 0;
  let j = 0;
  while (i < aLen && j < bLen) {
    let ca = a.charCodeAt(i);
    let cb = b.charCodeAt(j);
    if (ca === cb) {
      i++;
      j++;
      continue;
    }
    if (ca === 32 || (ca >= 9 && ca <= 13)) {
      do {
        i++;
      } while (i < aLen && ((ca = a.charCodeAt(i)) === 32 || (ca >= 9 && ca <= 13)));
      if (cb === 32 || (cb >= 9 && cb <= 13)) {
        do {
          j++;
        } while (j < bLen && ((cb = b.charCodeAt(j)) === 32 || (cb >= 9 && cb <= 13)));
      }
      continue;
    }
    if (cb === 32 || (cb >= 9 && cb <= 13)) {
      do {
        j++;
      } while (j < bLen && ((cb = b.charCodeAt(j)) === 32 || (cb >= 9 && cb <= 13)));
      continue;
    }
    return false;
  }
  while (i < aLen) {
    const c = a.charCodeAt(i);
    if (c !== 32 && (c < 9 || c > 13)) return false;
    i++;
  }
  while (j < bLen) {
    const c = b.charCodeAt(j);
    if (c !== 32 && (c < 9 || c > 13)) return false;
    j++;
  }
  return true;
}

// Built-in byte-level formatters: encode once, format directly to Uint8Array,
// verify `sameButSpaceBytes` directly on those buffers (zero redundant re-encoding),
// and decode once. Only used when `FORMATTERS[format]` is the unmodified built-in.
const BUILTIN_BYTE = {
  json: [json, jsonToBytes],
  xml: [xml, xmlToBytes],
  js: [js, jsToBytes],
  css: [css, cssToBytes],
};

// `text` as `change` returns it. Throws when `change` does, such as on a
// result longer than the engine's longest string, and when anything but
// whitespace differs: neither says that there was nothing to change.
function changedSpace(text, format, change) {
  if (text.length >= 4096) {
    const builtin = BUILTIN_BYTE[format];
    if (builtin && builtin[0] === change) {
      const src = encodeSafe(text);
      if (src) {
        const res = builtin[1](src);
        if (res === null) return text;
        if (!sameButSpaceBytes(src, res.out.subarray(0, res.length))) {
          throw new Error(`Prettify changed more than whitespace in a ${format} body`);
        }
        return decodeBytes(res.out, res.length);
      }
    } else if (format === "html" && change === html) {
      const src = encodeSafe(text);
      if (src && src.length === text.length) {
        const res = htmlAsciiToBytes(text, src);
        if (res === null) return text;
        if (!sameButSpaceBytes(src, res.out.subarray(0, res.length))) {
          throw new Error(`Prettify changed more than whitespace in a ${format} body`);
        }
        return decodeBytes(res.out, res.length);
      }
    }
  }
  const changed = change(text);
  if (!sameButSpace(text, changed)) throw new Error(`Prettify changed more than whitespace in a ${format} body`);
  return changed;
}

/**
 * `text` laid out as `format`, or `text` itself when it has no formatter.
 * Throws when the formatter fails, or would change more than whitespace. That
 * check is a safety net: it can't see whitespace put in the wrong place,
 * which is what scripts/check-prettify.sh is for.
 */
export function prettify(text, format) {
  return canPrettify(format) ? changedSpace(text, format, FORMATTERS[format]) : text;
}

// How a format's escapes are written out for reading.
const TO_READ = { json: showJsonEscapes, ndjson: showJsonEscapes, xml: showXmlReferences, html: showHtmlReferences };

/** `prettify` for a text that is only read: JSON, XML and HTML also show the characters their escapes stand for. */
export const prettifyToRead = (text, format) => {
  const laidOut = prettify(text, format);
  return TO_READ[format]?.(laidOut) ?? laidOut;
};

/** `changed`, made from the body `text`, with the line breaks of `text` when they are all "\r\n". */
export const keepBreaks = (text, changed) =>
  text.includes("\r\n") && !/\r(?!\n)|(?<!\r)\n/.test(text) ? changed.replace(/\r?\n/g, "\r\n") : changed;

/** Whether `text`, a body to send, stays as it is: its whitespace could mean something to who receives it. */
export const staysAsSent = (text, format) => (format === "lua" ? false : format === "json" ? spaceMatters(text) : isFramed(text));

/** `prettify` for a text that will be sent. */
export const prettifyToSend = (text, format) => (staysAsSent(text, format) ? text : keepBreaks(text, prettify(text, format)));

/** JSON put on one line again, by the same rules; any other format stays as it is. */
export const compact = (text, format) =>
  format === "json" && !staysAsSent(text, format) ? keepBreaks(text, changedSpace(text, format, compactJson)) : text;
