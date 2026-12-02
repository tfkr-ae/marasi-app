// The Armory rail icon's badge: the count of active runs (in progress or
// paused) across every template (the store's active set). None, no badge.

/** The active runs in words: "2 running", "1 running · 1 paused" or "2 paused". */
export function activeRunsText(count, paused = 0) {
  const running = count - paused;
  return [running && `${running} running`, paused && `${paused} paused`].filter(Boolean).join(" · ");
}

/** The badge label (null for none), its title and the rail icon's title for `count` active runs, `paused` of them paused. */
export function armoryBadge(count, paused = 0) {
  if (!count) return { label: null, text: "", title: "Armory" };
  const text = activeRunsText(count, paused);
  return { label: count > 99 ? "99+" : String(count), text, title: `Armory · ${text}` };
}
