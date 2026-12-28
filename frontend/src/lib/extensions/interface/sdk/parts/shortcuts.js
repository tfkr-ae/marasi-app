// Passes the researcher's shortcuts on to the app, ahead of the interface's
// own listeners. It adds nothing to `window.marasi`.
// Only a real press goes out, on a port the extension's code can't reach
// (../presses.js). The keys only say which presses to pass on: the extension's
// code could change them, so the app decides what one runs, by what `presses`
// read of it (../../parts/shortcuts.js).
import { typesWithAltGr } from "../../../../keybindings/interfaceShortcuts.js";
import { bindingFromEvent } from "../../../../keybindings/keys.js";

export function shortcuts(link, win, { presses }) {
  let anywhere = new Set();
  let outsideFields = new Set();
  link.onPush("shortcuts", "keys", (keys) => {
    anywhere = new Set(keys.anywhere);
    outsideFields = new Set(keys.outside_fields);
  });
  win.addEventListener(
    "keydown",
    (event) => {
      // No script can make this true, or change it.
      if (!event.isTrusted) return;
      const pressed = presses.read(event);
      const binding = bindingFromEvent(pressed);
      if (!anywhere.has(binding) && !outsideFields.has(binding)) return;
      if (pressed.field && (!anywhere.has(binding) || typesWithAltGr(pressed))) return;
      presses.take(event);
      presses.send(event);
    },
    true,
  );
  return {};
}
