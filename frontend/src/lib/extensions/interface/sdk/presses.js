// The port for what the researcher really does in the interface: the shortcuts
// they press (parts/shortcuts.js) and, on a phone, the swipe for the Marasi menu
// (parts/touch.js).
//
// The extension's code runs in this window too, and could fake either. So they
// have a port of their own, made here before any of that code runs. It gets
// nothing, so no event ever shows it, and it is used only with functions taken
// before the extension could replace them. (The link's port is no secret: it is
// the target of its own messages.) Its users send only what the browser says is
// real (`isTrusted`, which no script can set).

/** What the app is told of a press: what `bindingFromEvent` reads, and whether the key is held. */
const FIELDS = ["key", "code", "keyCode", "isComposing", "metaKey", "ctrlKey", "altKey", "shiftKey", "repeat"];

/**
 * Opens the port and hands its other end to the frame around this one, which
 * takes the first only (relay.js). `read(event)` is a key press as the browser
 * made it, `send(event)` tells the app of one, and `swipe()` of the swipe.
 */
export function openPresses(win) {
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
  return { read, send: (event) => apply(postMessage, port1, [read(event)]), swipe: () => apply(postMessage, port1, ["swipe"]) };
}
