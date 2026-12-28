// The extensions that wait for approval, in words: the Extensions rail icon's
// badge and the toast a project opens with.

/** The badge label (null for none) and the rail icon's title for `count` waiting extensions. */
export function waitingBadge(count) {
  if (!count) return { label: null, title: "Extensions" };
  return { label: count > 99 ? "99+" : String(count), title: `Extensions · ${count} need${count === 1 ? "s" : ""} approval` };
}

/** What the toast says of `extensions`, one or more that wait. */
export const waitingText = (extensions) => (extensions.length === 1 ? `${extensions[0].name} needs approval` : `${extensions.length} extensions need approval`);
