// The text the Ledger's and the Armory's Copy request and Copy response, and
// the Ledger's Send to CyberChef, take.
import { isSuperseded } from "../service/errors.js";

/**
 * The `side` ("request" or "response") of `pairs`, a blank line between them,
 * leaving out pairs without one. One pair alone gives `openText(id, side)`,
 * the text the drawer shows of it ("" when the drawer has none of it); else
 * each gives `readRaw(pair)`, its raw text.
 */
export async function pairsText(pairs, side, { openText, readRaw }) {
  const shown = pairs.length === 1 && openText(pairs[0].ID, side);
  if (shown) return shown;
  return (await Promise.all(pairs.map(readRaw))).filter(Boolean).join("\n\n");
}

/**
 * The `side` of pair `id` as a pane that has none of it yet copies it: its raw
 * text, read now by `getDetails`. Resolves to { text }, "" when there is none,
 * to { error } when the read failed, and to null when a connection switch
 * superseded it, which copies and says nothing.
 */
export async function readSide(id, side, getDetails) {
  try {
    const details = await getDetails(id);
    return { text: (side === "request" ? details?.Request?.Raw : details?.Response?.Raw) ?? "" };
  } catch (error) {
    return isSuperseded(error) ? null : { error };
  }
}
