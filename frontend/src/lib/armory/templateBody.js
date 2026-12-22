// The part of an Armory template that Prettify may lay out.
import { messageBody } from "../httpHighlight.js";
import { isMessageFraming } from "../httpHighlight/framedBodyParser.js";
import { templatePieces } from "../httpHighlight/armoryMarkers.js";
import { inChunks } from "../prettify/framing.js";
import { withDigits } from "../prettify/template.js";

/**
 * Where the body of a request template starts and its format, as `messageBody`
 * gives them: { from, format }. A marker or action that starts in the head
 * and goes on into the body stays whole, so the body starts after it. The
 * format is null for one with a message framing, whose lines mean something,
 * and one in chunks, whose sizes may be markers.
 */
export function templateBody(text, framing = "") {
  const { from, format } = messageBody(text);
  if (isMessageFraming(framing) || inChunks(text.slice(0, from), withDigits(text.slice(from)))) return { from, format: null };
  const last = templatePieces(text, from).at(-1);
  return { from: Math.max(from, last?.to ?? 0), format };
}
