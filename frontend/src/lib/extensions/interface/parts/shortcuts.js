// The researcher's shortcuts, pressed inside the interface. It gets the keys,
// and sends back the ones pressed. It can fake one, so the app looks up what
// the key runs (keybindings/interfaceShortcuts.js), and only for the interface
// that has the focus.
import { refuse } from "../refusal.js";

export const shortcuts = {
  start: (mount) => mount.app.shortcuts.keys.subscribe((keys) => mount.push("shortcuts", "keys", keys)),
  operations: {
    shortcut: {
      permission: null,
      // Whether it ran anything is the app's to know.
      run(mount, binding) {
        if (typeof binding !== "string") throw refuse("invalid_argument", "The key must be a string");
        if (mount.isShown() && mount.isFocused()) mount.app.shortcuts.press(binding);
      },
    },
  },
};
