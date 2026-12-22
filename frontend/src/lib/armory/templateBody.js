// The part of an Armory template that Prettify may lay out.
import { messageBody } from "../httpHighlight.js";
import { isMessageFraming } from "../httpHighlight/framedBodyParser.js";
import { templatePieces } from "../httpHighlight/armoryMarkers.js";
import { inChunks } from "../prettify/framing.js";
import { hasBranches, templateStays, withDigits } from "../prettify/template.js";
import { CHECKED } from "../prettify/sentBody.js";

/**
 * Where the body of a request template starts and its format, as `messageBody`
 * gives them: { from, format }. A marker or action that starts in the head
 * and goes on into the body stays whole, so the body starts after it. The
 * format is null for one with a message framing, whose lines mean something,
 * one in chunks, whose sizes may be markers, one with branches or loops,
 * which Prettify can't lay out, and a short one that it would leave as it is.
 */
export function templateBody(text, framing = "") {
  const { from, format } = messageBody(text);
  if (isMessageFraming(framing) || inChunks(text.slice(0, from), withDigits(text.slice(from)))) return { from, format: null };
  const last = templatePieces(text, from).at(-1);
  const start = Math.max(from, last?.to ?? 0);
  const body = text.slice(start);
  const stays = format && (body.length > CHECKED ? hasBranches(body) : templateStays(body, format));
  return { from: start, format: stays ? null : format };
}
