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

export const CLOSED_MENUS = Object.freeze({ overflowOpen: false, toolMenu: null });

/** Toggles the ⋯ overflow menu, closing any open tool popover. */
export function toggleOverflow(state) {
  return { overflowOpen: !state.overflowOpen, toolMenu: null };
}

/**
 * Transitions the title bar's menus when a tool is clicked, either directly
 * in the bar or inside the ⋯ overflow menu. A tool with `menu` opens/toggles
 * its popover; a toggle tool (`pressed !== undefined`) inside ⋯ keeps ⋯ open
 * so its checkmark reflects the change; plain actions close ⋯.
 */
export function activateTool(state, tool, { fromOverflow = false } = {}) {
  if (tool.menu) {
    if (!fromOverflow && state.toolMenu === tool.label) {
      return { state: CLOSED_MENUS, runClick: false };
    }
    return { state: { overflowOpen: false, toolMenu: tool.label }, runClick: false };
  }
  if (fromOverflow) {
    return {
      state: tool.pressed === undefined ? CLOSED_MENUS : state,
      runClick: true,
    };
  }
  return { state: CLOSED_MENUS, runClick: true };
}

/** Closes any menu whose trigger disappeared, keeping an open tool popover across bar ↔ ⋯ moves. */
export function syncMenus(state, { barTools, menuTools }) {
  const overflowOpen = state.overflowOpen && menuTools.length > 0;
  const all = [...barTools, ...menuTools];
  const toolMenu = state.toolMenu && all.some((t) => t.menu && t.label === state.toolMenu) ? state.toolMenu : null;
  if (overflowOpen === state.overflowOpen && toolMenu === state.toolMenu) return state;
  return { overflowOpen, toolMenu };
}

/** The tool whose popover menu is currently open, or null. */
export function activeToolMenu(state, tools) {
  if (!state.toolMenu) return null;
  return tools.find((tool) => tool.menu && tool.label === state.toolMenu) ?? null;
}

/**
 * Next focus index in a menu of `count` enabled items for ArrowDown, ArrowUp,
 * Home or End, or -1 for any other key or an empty list.
 */
export function nextMenuIndex(count, current, key) {
  if (count <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") return current < 0 ? 0 : (current + 1) % count;
  if (key === "ArrowUp") return current < 0 ? count - 1 : (current - 1 + count) % count;
  return -1;
}
