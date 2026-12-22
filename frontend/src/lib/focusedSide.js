// Which side of a pair a shortcut acts on: the pane with the focus. A pane
// and its header carry `data-pane-side` ("request" or "response"; "template"
// is the Armory's own editor, beside the drawer's pair).
//
// The focused element alone doesn't say. WebKit, the macOS webview, gives a
// clicked button no focus, so after a click on a pane's button nothing has
// it; the Marasi menu takes it while an action is picked; and an editor that
// a skeleton replaces loses it. So the last pane clicked or focused counts
// until the focus or a click goes elsewhere.

const PANE = "[data-pane-side]";
const paneOf = (target) => target?.closest?.(PANE) ?? null;
// The Marasi menu is the app's <dialog>.
const inMenu = (target) => Boolean(target?.closest?.("dialog"));

/** Follows the focus in `doc`: { side(), stop() }. */
export function trackFocusedSide(doc) {
  let pane = null;
  let pressed = false;

  const onMouseDown = ({ target }) => {
    if (inMenu(target)) return;
    pressed = true;
    pane = paneOf(target);
  };
  const onMouseUp = () => (pressed = false);
  // While the mouse is down, what it pressed has said which pane.
  const onFocusIn = ({ target }) => {
    if (!pressed && !inMenu(target)) pane = paneOf(target);
  };
  const onFocusOut = ({ target, relatedTarget }) => {
    if (pressed || relatedTarget || inMenu(target)) return;
    const left = pane;
    // Once the focus has settled: gone from an editor still there (Escape).
    setTimeout(() => {
      if (pane === left && target.isConnected && doc.hasFocus() && doc.activeElement === doc.body) pane = null;
    });
  };

  const listeners = { mousedown: onMouseDown, mouseup: onMouseUp, focusin: onFocusIn, focusout: onFocusOut };
  for (const [type, listener] of Object.entries(listeners)) doc.addEventListener(type, listener, true);

  return {
    /** "request", "response", "template", or null when neither pane has the focus or shows. */
    side: () => (pane?.isConnected && pane.getClientRects().length ? (pane.dataset.paneSide ?? null) : null),
    stop() {
      for (const [type, listener] of Object.entries(listeners)) doc.removeEventListener(type, listener, true);
    },
  };
}

const app = typeof document === "undefined" ? null : trackFocusedSide(document);

/** The focused side in the app, or null for neither. */
export const focusedSide = () => app?.side() ?? null;
