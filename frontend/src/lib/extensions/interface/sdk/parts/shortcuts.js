// Passes the researcher's shortcuts on to the app, ahead of the interface's
// own listeners. It adds nothing to `window.marasi`.
// Only a real press goes out, on a port the extension's code can't reach
// (../presses.js).
import { isEditable } from "../../../../keybindings/gate.js";
import { bindingFromEvent } from "../../../../keybindings/keys.js";

// AltGr types a character, and Windows says Ctrl+Alt for it.
const typesWithAltGr = (event) => event.ctrlKey && event.altKey && Boolean(event.getModifierState?.("AltGraph"));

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
      const binding = bindingFromEvent(presses.read(event));
      // The field itself, also one inside a component's shadow root.
      const inField = isEditable(event.composedPath()[0]);
      if (inField ? !anywhere.has(binding) || typesWithAltGr(event) : !anywhere.has(binding) && !outsideFields.has(binding)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      presses.send(event);
    },
    true,
  );
  return {};
}
