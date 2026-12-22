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

/**
 * What a page's Prettify shortcut turns over where one pane's Prettify is its
 * own, an edit of its text, and the other follows the shared toggle: { own,
 * shared }, each the value to set, or undefined to leave it. The focused pane,
 * and with neither focused both, by the rule of `toggle`.
 *
 * `focused` is `focusedSide()` and `editable` the side whose Prettify is its
 * own. `offered` says whether that one can be prettified, `shows` whether the
 * other pane shows a text, and `own` and `shared` whether each is on.
 */
export function prettifyStep({ focused, editable, offered, shows = true, own, shared }) {
  const side = focused ?? (!shows ? editable : null);
  if (side === editable) return offered ? { own: !own } : {};
  if (side || !offered) return { shared: !shared };
  const on = !(own && shared);
  return { own: on, shared: on };
}
