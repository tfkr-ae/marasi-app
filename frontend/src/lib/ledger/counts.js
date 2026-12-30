// How the Ledger writes counts: "1 request", "1,200 requests", "100,000+",
// "match" or "matches". Numbers use the reader's locale, as the rest of the
// app does.

/** `n` with "+" when Marasi capped the count, so more matched. */
export function formatCount(n, capped = false) {
  return `${n.toLocaleString()}${capped ? "+" : ""}`;
}

/** "1 request", "3 requests"; `many` for irregular plurals. */
export function plural(n, one, many = one + "s") {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

/** "1 request", "3 requests". */
export function requestCount(n) {
  return plural(n, "request");
}

/** " 2 of them are evidence in a finding.", to end a delete's question; "" for none. */
export function evidenceText(evidence) {
  if (!evidence) return "";
  return ` ${evidence === 1 ? "1 of them is" : `${evidence.toLocaleString()} of them are`} evidence in a finding.`;
}

/**
 * What a delete of `what` ("this run") and its requests asks. `all` holds the
 * Ledger store's deletionCounts for each run it covers. A null count, which
 * couldn't be read, still says the requests go, and null evidence that it
 * couldn't be checked.
 */
export function deletionText(what, all) {
  const count = all.some((counts) => counts.count == null) ? null : all.reduce((sum, counts) => sum + counts.count, 0);
  const capped = all.some((counts) => counts.capped);
  const requests =
    count === 0 ? "" : count == null ? " and its requests" : ` and its ${formatCount(count, capped)} ${count === 1 ? "request" : "requests"}`;

  const evidence = all.reduce((sum, counts) => sum + (counts.evidence ?? 0), 0);
  const unchecked = all.some((counts) => counts.evidence == null && counts.count !== 0);
  let warning = evidenceText(evidence);
  if (unchecked && !evidence) warning = " Couldn't check them for evidence in a finding.";
  else if (unchecked) warning = ` At least${warning.slice(0, -1)}; couldn't check them all.`;
  return `Delete ${what}${requests}?${warning} This can't be undone.`;
}

/** "match" or "matches" for `count`; `more` means there could be more. */
export function matchNoun(count, more = false) {
  return count === 1 && !more ? "match" : "matches";
}

/**
 * A menu row's match count, { count, capped }: "…" while loading
 * (undefined), "–" when it couldn't be counted (null), "!" for a query
 * Marasi rejects ({ error }), "100,000+" past Marasi's cap.
 */
export function matchCountText(count) {
  if (count === undefined) return "…";
  if (count === null) return "–";
  if (count.error) return "!";
  return formatCount(count.count, count.capped);
}

/**
 * Why a change to a ⌘A selection of `n` matching requests (null while
 * counted) touched none of them, for its toast. `change` is { type, name?,
 * noun? }: highlight, clear-highlight, clear-notes, add-to-launchpad,
 * remove-from-launchpad, link, unlink, or anything else. `request` words
 * one pair; the Launchpad, whose selection is never ⌘A, passes "request".
 */
export function unchangedText(change, n, request = "matching request") {
  if (n === 0) return `No ${request}s to change`;
  const one = n === 1;
  const counted = n == null ? `${request}s` : `${n.toLocaleString()} ${request}s`;
  // "All 3 matching requests were already …" / "The matching request was already …"
  const all = (rest) => (one ? `The ${request} was already ${rest}` : `All ${counted} were already ${rest}`);
  // "None of the 3 matching requests had …" / "The matching request had no …"
  const none = (verb, what, single) =>
    one ? `The ${request} ${single}` : `None of the ${counted} ${verb} ${what}`;
  const name = `"${change.name}"`;
  switch (change.type) {
    case "highlight":
      return all(`highlighted ${name}`);
    case "clear-highlight":
      return none("had", "a highlight", "had no highlight");
    case "clear-notes":
      return none("had", "a note", "had no note");
    case "add-to-launchpad":
      return all(`in ${name}`);
    case "remove-from-launchpad":
      return none("were", `in ${name}`, `wasn't in ${name}`);
    case "link":
      return all(`linked to ${change.noun} ${name}`);
    case "unlink":
      return none("were", `linked to ${change.noun} ${name}`, `wasn't linked to ${change.noun} ${name}`);
    default:
      return one ? `The ${request} didn't change` : `None of the ${counted} changed`;
  }
}

/**
 * The toast for a link or unlink that changed `count` requests. `change` is
 * { type: "link" | "unlink", noun, name }, as unchangedText takes it.
 */
export function linkedText(change, count) {
  const link = change.type === "link";
  return `${link ? "Linked" : "Unlinked"} ${requestCount(count)} ${link ? "to" : "from"} ${change.noun} "${change.name}"`;
}
