// Prettify's formatters: each turns a body into the same body laid out on
// indented lines. They run in a web worker (worker.js); the app asks for them
// through client.js.
import { css } from "./css.js";
import { form } from "./form.js";
import { html } from "./html.js";
import { js } from "./js.js";
import { compactJson, json, linesMatter, ndjson } from "./json.js";
import { xml } from "./xml.js";

/**
 * The formatters by the body format they handle, as `resolveBodyFormat` names
 * it (httpHighlight/resolveBody.js). Each takes the body's text and returns
 * it with only ASCII whitespace between tokens added or removed. Text that is
 * cut short or invalid is laid out as far as it can be read.
 */
export const FORMATTERS = { json, ndjson, form, js, css, xml, html };

/** Whether a body of this format can be prettified. */
export const canPrettify = (format) => Object.hasOwn(FORMATTERS, format ?? "");

const isSpace = (c) => c === 32 || (c >= 9 && c <= 13);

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

// `text` as `change` returns it, or `text` itself when `change` fails or
// anything but whitespace differs.
function changedSpace(text, format, change) {
  let changed;
  try {
    changed = change(text);
  } catch (error) {
    // Such as a result longer than the engine's longest string.
    console.error(`Prettify failed on a ${format} body`, error);
    return text;
  }
  return sameButSpace(text, changed) ? changed : text;
}

/**
 * `text` laid out as `format`, or `text` itself when it has no formatter,
 * the formatter fails, or anything but whitespace would change. That last
 * check is a safety net: it can't see whitespace put in the wrong place,
 * which is what scripts/check-prettify.sh is for.
 */
export function prettify(text, format) {
  return canPrettify(format) ? changedSpace(text, format, FORMATTERS[format]) : text;
}

/** `changed`, made from the body `text`, with the line breaks of `text` when they are all "\r\n". */
export const keepBreaks = (text, changed) =>
  text.includes("\r\n") && !/\r(?!\n)|(?<!\r)\n/.test(text) ? changed.replace(/\r?\n/g, "\r\n") : changed;

/** `prettify` for a text that will be sent: JSON whose line breaks could mean something stays as it is. */
export const prettifyToSend = (text, format) =>
  format === "json" && linesMatter(text) ? text : keepBreaks(text, prettify(text, format));

/** JSON put on one line again, by the same rules; any other format, and JSON whose line breaks could mean something, stays as it is. */
export const compact = (text, format) =>
  format === "json" && !linesMatter(text) ? keepBreaks(text, changedSpace(text, format, compactJson)) : text;

/** What the worker can do to a body, by name. */
export const JOBS = { prettify, prettifyToSend, compact };
