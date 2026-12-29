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
/** As `isEditable` (keybindings/gate.js), which the extension could change. */
const FIELD_TAGS = { __proto__: null, input: true, select: true, textarea: true };

/**
 * Opens the port and hands its other end to the frame around this one, which
 * takes the first only (relay.js).
 *
 * - `read(event)`: a key press as the browser made it, with `field`, whether
 *   it was pressed in a field, and `altGraph`, whether AltGr was down.
 * - `take(event)`: keeps it from the extension's code and the browser.
 * - `send(event)`: tells the app of one.
 * - `swipe()`: tells it of the swipe.
 */
export function openPresses(win) {
  const { apply } = Reflect;
  const { port1, port2 } = new MessageChannel();
  const { postMessage } = port1;
  const getter = (of, name) => Object.getOwnPropertyDescriptor(of.prototype, name).get;
  const getters = FIELDS.map((field) => getter(win.KeyboardEvent, field));
  const { getModifierState } = win.KeyboardEvent.prototype;
  const { composedPath, preventDefault, stopImmediatePropagation } = win.Event.prototype;
  const { closest } = win.Element.prototype;
  const localName = getter(win.Element, "localName");
  const isContentEditable = getter(win.HTMLElement, "isContentEditable");
  win.parent.postMessage({ marasi: "presses" }, "*", [port2]);
  function inField(event) {
    try {
      // The field itself, also one inside a component's shadow root.
      const target = apply(composedPath, event, [])[0];
      return FIELD_TAGS[apply(localName, target, [])] === true || apply(closest, target, [".cm-editor"]) !== null || apply(isContentEditable, target, []);
    } catch {
      // The document, or an element of SVG's.
      return false;
    }
  }
  // What the browser says of `event`, whatever the extension made of its class,
  // in an object that inherits nothing the extension could have changed.
  function read(event) {
    const pressed = { __proto__: null };
    for (let i = 0; i < FIELDS.length; i++) pressed[FIELDS[i]] = apply(getters[i], event, []);
    pressed.field = inField(event);
    pressed.altGraph = apply(getModifierState, event, ["AltGraph"]);
    return pressed;
  }
  return {
    read,
    take(event) {
      apply(preventDefault, event, []);
      apply(stopImmediatePropagation, event, []);
    },
    send: (event) => apply(postMessage, port1, [read(event)]),
    swipe: () => apply(postMessage, port1, ["swipe"]),
  };
}
