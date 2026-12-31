// The Messages modal table's sort: the # column sorts by message id, Dir by
// direction, either way; a sort of null keeps the kind's order. Ties keep
// the list's order.

const text = (value) => String(value ?? "").toLowerCase();
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** `messages` under `sorting` ({ id: "ID" | "Direction", desc } or null). */
export function sortMessages(messages, sorting, directionOf) {
  if (!sorting || messages.length < 2) return messages;
  const key = sorting.id === "Direction" ? (m) => text(directionOf(m)) : (m) => text(m.ID);
  const sign = sorting.desc ? -1 : 1;
  // Messages usually come in id order: verify in place without allocating a keys array.
  let ordered = true;
  let prev = key(messages[0]);
  for (let i = 1; i < messages.length; i++) {
    const cur = key(messages[i]);
    if (sign * compare(prev, cur) > 0) {
      ordered = false;
      break;
    }
    prev = cur;
  }
  if (ordered) return messages;
  const keys = messages.map(key);
  return messages
    .map((_, i) => i)
    .sort((a, b) => sign * compare(keys[a], keys[b]) || a - b)
    .map((i) => messages[i]);
}

/** A header click on `id`: ascending, then descending, then no sort. */
export function toggleSort(sorting, id) {
  if (sorting?.id !== id) return { id, desc: false };
  return sorting.desc ? null : { id, desc: true };
}
