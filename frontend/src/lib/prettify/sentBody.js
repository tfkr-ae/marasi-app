// The body of a text to send that Prettify may lay out.
import { messageBody } from "../httpHighlight.js";
import { staysAsSent } from "./formatters.js";

/**
 * A longer body isn't read to see whether Prettify would leave it as it is:
 * this runs on every keystroke, and takes 0.3 ms for one of this length (1.5
 * for a template's), but about 40 for 10 MB. Its button shows, and does nothing then.
 */
export const CHECKED = 64 * 1024;

/**
 * Where the body of a text to send starts and its format, { from, format }:
 * an HTTP message's (`messageBody`), or a bare body's with its `format`. The
 * format is null for a short body that Prettify would leave as it is.
 */
export function sentBody(text, format = undefined) {
  const body = format === undefined ? messageBody(text) : { from: 0, format };
  if (!body.format || text.length - body.from > CHECKED) return body;
  return staysAsSent(text.slice(body.from), body.format) ? { ...body, format: null } : body;
}
