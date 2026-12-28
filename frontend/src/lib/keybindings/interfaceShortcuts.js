// The researcher's shortcuts for an extension's interface, whose keydowns the
// app can't see (docs/agents/maps/extensions.md, "Shortcuts inside it"). The
// interface gets the keys, passes back the ones pressed, and the dispatcher
// says what they run now.
import { bindingFromEvent, isModifiedBinding } from "./keys.js";
import { MACOS } from "./platform.js";

/** The contexts whose actions an interface's keys may run: never a page's. */
const CONTEXTS = ["global", "interface"];

// The keys that edit text, or move and select in it. A binding on one leaves
// it to a focused field. Every other modified key runs from a field too, as on
// the app's own pages.
const MOVES = "(shift\\+)?(arrow(up|down|left|right)|backspace|delete|insert|home|end)";
const EDITS = {
  mac: new RegExp(`^(meta\\+([acvxz]|shift\\+[vz]|alt\\+shift\\+v)|ctrl\\+[abdefhknoptvy]|(meta|ctrl|alt)\\+${MOVES})$`),
  other: new RegExp(`^ctrl\\+([acvxyz]|shift\\+[vz]|${MOVES})$`),
};
const belongsToField = (binding, platform) => !isModifiedBinding(binding) || EDITS[platform === MACOS ? "mac" : "other"].test(binding);

/** Whether a press typed a character: Windows says Ctrl+Alt for AltGr. */
export const typesWithAltGr = ({ ctrlKey, altKey, altGraph }) => ctrlKey && altKey && altGraph;

function keysOf({ catalog, platform, bindingsFor }) {
  const bindings = [...new Set(CONTEXTS.flatMap((context) => catalog.inContext(context)).flatMap(({ id }) => bindingsFor(id)))];
  return {
    anywhere: bindings.filter((binding) => !belongsToField(binding, platform)),
    outside_fields: bindings.filter((binding) => belongsToField(binding, platform)),
  };
}

/**
 * `dispatcher`'s shortcuts for interfaces. `getState` gives the dispatcher
 * state, null before the app has started.
 *
 * - `keys`: a store of the canonical bindings, `{anywhere, outside_fields}`:
 *   those that also run from a focused field, and those that stay with it. It
 *   is set again when the profile, a binding, the rail order or the interfaces
 *   change.
 * - `press(pressed)`: runs what the key is for, if anything. `pressed` is what
 *   the interface's page read of the event (sdk/presses.js), its `field` and
 *   `altGraph` too. A key that belongs to a field runs nothing from one.
 */
export function interfaceShortcuts(dispatcher, getState, { closeMenu } = {}) {
  return {
    keys: { subscribe: (fn) => dispatcher.subscribe((snapshot) => fn(keysOf(snapshot))) },
    press(pressed) {
      const binding = bindingFromEvent(pressed);
      if (!binding || (pressed.field && (belongsToField(binding, dispatcher.platform) || typesWithAltGr(pressed)))) return false;
      const state = getState();
      return Boolean(state) && dispatcher.press(binding, state, { contexts: CONTEXTS, closeMenu });
    },
  };
}
