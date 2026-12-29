// The rigs that wait for approval, in words: the Rigging rail icon's
// badge and the toast a project opens with.

/** The badge label (null for none) and the rail icon's title for `count` waiting rigs. */
export function waitingBadge(count) {
  if (!count) return { label: null, title: "Rigging" };
  return { label: count > 99 ? "99+" : String(count), title: `Rigging · ${count} need${count === 1 ? "s" : ""} approval` };
}

/** What the toast says of `extensions`, one or more that wait. */
export const waitingText = (extensions) => (extensions.length === 1 ? `${extensions[0].name} needs approval` : `${extensions.length} rigs need approval`);
