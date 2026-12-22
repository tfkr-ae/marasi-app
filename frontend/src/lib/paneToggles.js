// Prettify and Wrap lines, for the request and for the response: each side
// follows the setting's default until its own toggle is used, and then keeps
// that value across pairs and pages until the app restarts or the default is
// chosen again in Settings. stores.js holds the app's two.
import { derived, get, writable } from "svelte/store";

/** One toggle: a store of { request, response }, whether it is on for each. */
export function createPaneToggle(initial) {
  const state = writable({ standard: initial, overrides: {} });
  const sides = derived(state, ({ standard, overrides }) => ({ request: standard, response: standard, ...overrides }));
  const set = (side, on) => state.update((s) => ({ ...s, overrides: { ...s.overrides, [side]: on } }));

  return {
    subscribe: sides.subscribe,
    set,
    /** Turns `side` over. With none, both sides go off when both are on, and else on. */
    toggle(side) {
      const now = get(sides);
      if (side) return set(side, !now[side]);
      const on = !(now.request && now.response);
      state.update((s) => ({ ...s, overrides: { request: on, response: on } }));
    },
    /** Takes the setting's value, and drops both sides' own. */
    setDefault: (on) => state.set({ standard: on, overrides: {} }),
    /** For an editor that is neither side: what both sides are when they agree, else the default. */
    shared: derived([state, sides], ([{ standard }, { request, response }]) => (request === response ? request : standard)),
  };
}
