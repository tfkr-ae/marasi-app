// Pure-JS helpers for Armory's phone-width 3-pane swipeable layout
// (Request | Params | Run). Kept DOM-free so `node --test` runs it directly.

export const ARMORY_PHONE_TABS = ["request", "parameters", "run"];

/** Returns the 0-based pager slide index for an Armory phone tab key. */
export function phoneTabIndex(tab) {
  const index = ARMORY_PHONE_TABS.indexOf(tab);
  return index >= 0 ? index : 0;
}

/**
 * Keyboard navigation for the 3-tab Armory phone strip.
 * Returns the next tab key for ArrowLeft/ArrowRight/Home/End, or null otherwise.
 */
export function nextPhoneTab(current, key) {
  const index = phoneTabIndex(current);
  if (key === "ArrowRight") return ARMORY_PHONE_TABS[(index + 1) % ARMORY_PHONE_TABS.length];
  if (key === "ArrowLeft") return ARMORY_PHONE_TABS[(index - 1 + ARMORY_PHONE_TABS.length) % ARMORY_PHONE_TABS.length];
  if (key === "Home") return ARMORY_PHONE_TABS[0];
  if (key === "End") return ARMORY_PHONE_TABS[ARMORY_PHONE_TABS.length - 1];
  return null;
}

/**
 * `swipePanes` `takes` guard for the Armory phone pager: horizontal swipes
 * starting inside a `[data-horizontal-scroll]` strip (such as the Mark ribbon)
 * stay with that scrollable strip instead of switching workspace tabs.
 */
export function armoryPagerTakes(_dx, target) {
  const el = target?.closest ? target : target?.parentElement;
  if (!el) return true;
  return !el.closest("[data-horizontal-scroll]");
}

/**
 * Whether the Run tab should show a validation error dot (either an active
 * server/client validation error or missing per-position wordlists).
 */
export function hasRunValidationError({ validationError = "", wireResolution = null, positionCount = 0 }) {
  if (validationError) return true;
  return Boolean(wireResolution?.perPosition && positionCount > 0 && wireResolution.missingCount > 0);
}
