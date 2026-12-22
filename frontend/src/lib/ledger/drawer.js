// What the Ledger drawer shows of the focused pair: its request and response
// text, its timing, and what it is linked to.

/**
 * The raw request and response text from the full pair read (GetRawDetails),
 * which each pane shows through its `createShownText` (lib/prettify).
 * `incomingResponse`, a response that arrived after the pair was selected,
 * replaces the one read with it, and `joinedResponse` (an ended SSE pair's
 * joined response) replaces both.
 */
export function drawerBodies(details, { incomingResponse = null, joinedResponse = null } = {}) {
  return {
    request: details?.Request?.Raw ?? "",
    response: joinedResponse ?? (incomingResponse ?? details?.Response)?.Raw ?? "",
  };
}

/**
 * The time from a pair's request to its response, "77 ms" or "1.24 s"; ""
 * while it has none (Marasi's zero time reads as none).
 */
export function pairTiming(pair) {
  const requested = Date.parse(pair?.RequestedAt);
  const responded = Date.parse(pair?.RespondedAt);
  if (!(requested > 0) || !(responded >= requested)) return "";
  const ms = responded - requested;
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`;
}

/** The findings or test cases (each with `Requests`) that list pair `id`. */
export function linkedTo(id, records) {
  return (records ?? []).filter((record) => (record.Requests ?? []).some((request) => String(request) === String(id)));
}

/** A pair's metadata as indented JSON, as the metadata modal showed it. */
export function metadataText(metadata) {
  if (metadata == null) return "";
  if (typeof metadata === "string") return metadata;
  try {
    return JSON.stringify(metadata, null, 2);
  } catch {
    return String(metadata);
  }
}
