// The researcher's shortcuts, pressed inside the interface. It gets the keys,
// and sends back the real presses of them, on a port the extension's own code
// can't reach (sdk/presses.js). There is no operation for it, so
// nothing sent on the interface's own port runs one. The app looks up what the
// key runs (keybindings/interfaceShortcuts.js), and only for the interface that
// has the focus.
import { bindingFromEvent } from "../../../keybindings/keys.js";

function listen(mount) {
  const here = () => mount.extension() !== null && mount.isShown() && mount.isFocused();
  mount.presses.onmessage = async ({ data: pressed }) => {
    // The other thing on this port (touch.js).
    if (pressed === "swipe") return;
    // A held key is one press.
    if (pressed.repeat || !here()) return;
    // The browser has to say so too, in case the port isn't as private as
    // meant. No browser counts Escape as use, with or without a modifier.
    if (pressed.key !== "Escape" && !(await mount.wasUsed())) return;
    if (here()) mount.app.shortcuts.press(bindingFromEvent(pressed));
  };
  return () => mount.presses.close();
}

export const shortcuts = {
  start(mount) {
    const stops = [listen(mount), mount.app.shortcuts.keys.subscribe((keys) => mount.push("shortcuts", "keys", keys))];
    return () => stops.forEach((stop) => stop());
  },
};
