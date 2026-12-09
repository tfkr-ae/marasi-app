// Layout rules for the sidebar header (DockHeader.svelte).

// The title bar's sizes in rem, as DockHeader draws them.
const SIDES = 0.75 + 0.25; // pl-3 + pr-1
const GAP = 0.25; // gap-1 between its items
const COMPACT_MARGIN = 0.125; // ml-0.5 before a compact action
const RULE_MARGIN = 0.25; // mx-0.5 around the rule before collapse
const RULE_PX = 1; // the rule itself (w-px)

/**
 * The title bar's width in px with `shown` tools beside the title, and the
 * ⋯ button when some don't show. Its items, each a gap apart: the title, a
 * spacer, the tools, ⋯, the compact actions, the rule and collapse. `icon`
 * is a button's width in px (larger on mobile), the rest scales with `rem`.
 */
export function titleBarWidth({ titleWidth, rem, icon, shown, menu, compact }) {
  const buttons = shown + (menu ? 1 : 0) + compact + 1;
  const items = 2 + buttons + 1;
  const remWidth = SIDES + (items - 1) * GAP + compact * COMPACT_MARGIN + RULE_MARGIN;
  return titleWidth + buttons * icon + remWidth * rem + RULE_PX;
}

/**
 * How many of the title bar's `tools` fit beside the title, the rest going
 * into a ⋯ menu, so the title never truncates. `barWidth` and `titleWidth`
 * are in px, `rem` the root font size in px (Text size scales it), `icon`
 * a button's width in px, and `compact` how many compact actions (+) the bar
 * holds.
 */
export function fitTools({ barWidth, titleWidth, rem, icon, tools, compact }) {
  for (let shown = tools; shown > 0; shown--) {
    if (titleBarWidth({ titleWidth, rem, icon, shown, menu: shown < tools, compact }) <= barWidth) return shown;
  }
  return 0;
}
