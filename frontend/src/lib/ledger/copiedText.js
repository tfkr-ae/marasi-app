// The text the Ledger's Copy request, Copy response and Send to CyberChef take.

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
