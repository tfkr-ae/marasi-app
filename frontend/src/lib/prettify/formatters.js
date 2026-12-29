// Prettify's formatters: each turns a body into the same body laid out on
// indented lines. They run in a web worker (worker.js); the app asks for them
// through client.js.
import { css } from "./css.js";
import { showHtmlReferences, showJsonEscapes, showXmlReferences } from "./escapes.js";
import { form } from "./form.js";
import { isFramed } from "./framing.js";
import { html } from "./html.js";
import { js } from "./js.js";
import { compactJson, json, ndjson, spaceMatters } from "./json.js";
import { isSpace } from "./lines.js";
import { lua } from "./lua.js";
import { xml } from "./xml.js";

/**
 * The formatters by the body format they handle, as `resolveBodyFormat` names
 * it (httpHighlight/resolveBody.js). Each takes the body's text and returns
 * it with only ASCII whitespace between tokens added or removed. Text that is
 * cut short or invalid is laid out as far as it can be read.
 */
export const FORMATTERS = { json, ndjson, form, js, css, xml, html, lua };

/** Whether a body of this format can be prettified. */
export const canPrettify = (format) => Object.hasOwn(FORMATTERS, format ?? "");

/** Whether two texts are the same apart from their ASCII whitespace. */
function sameButSpace(a, b) {
  let i = 0;
  let j = 0;
  for (;;) {
    while (i < a.length && isSpace(a.charCodeAt(i))) i++;
    while (j < b.length && isSpace(b.charCodeAt(j))) j++;
    if (i >= a.length || j >= b.length) return i >= a.length && j >= b.length;
    if (a.charCodeAt(i++) !== b.charCodeAt(j++)) return false;
  }
}

// `text` as `change` returns it. Throws when `change` does, such as on a
// result longer than the engine's longest string, and when anything but
// whitespace differs: neither says that there was nothing to change.
function changedSpace(text, format, change) {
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
