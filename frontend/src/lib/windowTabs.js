// The Window tabs setting (window_tabs in app config, window_tabs.go):
// whether macOS opens a new connection window as a tab.

/** The choices, in the order Settings shows them. */
export const WINDOW_TABS = [
  ["system", "Follow system"],
  ["always", "Always"],
  ["never", "Never"],
];

/** The saved choice; anything unknown reads as "system", as Go does. */
export function windowTabsFrom(value) {
  return WINDOW_TABS.some(([id]) => id === value) ? value : "system";
}

/** Settings shows the choice only where connection windows open on macOS. */
export function windowTabsShown(windows, desktopOS) {
  return Boolean(windows) && desktopOS === "darwin";
}
