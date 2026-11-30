// Stepping through a record's linked requests on a phone (RequestStepper):
// where the picked one sits, and which one a step lands on. IDs compare as
// strings, as the evidence list's do. Plain JS for node --test.

/** The picked request's index in `ids`, or -1. */
export function indexOfRequest(ids, selected) {
  if (selected == null) return -1;
  return ids.findIndex((id) => String(id) === String(selected));
}

/** The request `delta` steps from `selected`, or `selected` itself past either end. */
export function stepRequest(ids, selected, delta) {
  const index = indexOfRequest(ids, selected);
  if (index < 0) return ids[0] ?? null;
  const next = index + delta;
  return next >= 0 && next < ids.length ? ids[next] : selected;
}
