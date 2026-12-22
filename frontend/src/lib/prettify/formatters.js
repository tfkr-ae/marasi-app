// Prettify's formatters: each turns a body into the same body laid out on
// indented lines. They run in a web worker (worker.js); the app asks for them
// through client.js.
import { css } from "./css.js";
import { form } from "./form.js";
import { html } from "./html.js";
import { js } from "./js.js";
import { json, ndjson } from "./json.js";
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

/**
 * `text` laid out as `format`, or `text` itself when it has no formatter,
 * the formatter fails, or anything but whitespace would change. That last
 * check is a safety net: it can't see whitespace put in the wrong place,
 * which is what scripts/check-prettify.sh is for.
 */
export function prettify(text, format) {
  if (!canPrettify(format)) return text;
  let pretty;
  try {
    pretty = FORMATTERS[format](text);
  } catch (error) {
    // Such as a result longer than the engine's longest string.
    console.error(`Prettify failed on a ${format} body`, error);
    return text;
  }
  return sameButSpace(text, pretty) ? pretty : text;
}
