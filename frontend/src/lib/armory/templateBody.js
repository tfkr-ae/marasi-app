// The part of an Armory template that Prettify may lay out.
import { messageBody } from "../httpHighlight.js";
import { isMessageFraming } from "../httpHighlight/framedBodyParser.js";
import { templatePieces } from "../httpHighlight/armoryMarkers.js";
import { hasBranches } from "../prettify/template.js";

/**
 * Where the body of a request template starts and its format, as `messageBody`
 * gives them: { from, format }. A marker or action that starts in the head
 * and goes on into the body stays whole, so the body starts after it. The
 * format is null for one with a message framing, whose lines mean something,
 * and one with branches or loops, which Prettify can't lay out.
 */
export function templateBody(text, framing = "") {
  const { from, format } = messageBody(text);
  if (isMessageFraming(framing)) return { from, format: null };
  const last = templatePieces(text, from).at(-1);
  const start = Math.max(from, last?.to ?? 0);
  return { from: start, format: hasBranches(text.slice(start)) ? null : format };
}
