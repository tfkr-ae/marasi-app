// Passes the researcher's shortcuts on to the app, ahead of the interface's
// own listeners. It adds nothing to `window.marasi`.
//
// The extension's code runs in this window too, and could fake a press. So the
// presses have a port of their own, made here before any of that code runs. It
// gets nothing, so no event ever shows it, and it is used only with functions
// taken before the extension could replace them. (The link's port is no
// secret: it is the target of its own messages.) Only a real press goes out
// on it, as the browser made it.
import { isEditable } from "../../../../keybindings/gate.js";
import { bindingFromEvent } from "../../../../keybindings/keys.js";

/** What the app is told of a press: what `bindingFromEvent` reads, and whether the key is held. */
const FIELDS = ["key", "code", "keyCode", "isComposing", "metaKey", "ctrlKey", "altKey", "shiftKey", "repeat"];

/** Opens the port for presses and hands its other end to the frame around this one, which takes the first only (relay.js). Returns `{read, send}`. */
function openPresses(win) {
  const { apply } = Reflect;
  const { port1, port2 } = new MessageChannel();
  const { postMessage } = port1;
  const getters = FIELDS.map((field) => Object.getOwnPropertyDescriptor(win.KeyboardEvent.prototype, field).get);
  win.parent.postMessage({ marasi: "presses" }, "*", [port2]);
  // What the browser says of `event`, whatever the extension made of its class,
  // in an object that inherits nothing the extension could have changed.
  function read(event) {
    const pressed = { __proto__: null };
    for (let i = 0; i < FIELDS.length; i++) pressed[FIELDS[i]] = apply(getters[i], event, []);
    return pressed;
  }
  return { read, send: (event) => apply(postMessage, port1, [read(event)]) };
}

// AltGr types a character, and Windows says Ctrl+Alt for it.
const typesWithAltGr = (event) => event.ctrlKey && event.altKey && Boolean(event.getModifierState?.("AltGraph"));

export function shortcuts(link, win) {
  const presses = openPresses(win);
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
