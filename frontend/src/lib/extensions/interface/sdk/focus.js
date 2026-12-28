// Gives the focus back to what had it, once the app returns it: after ⌘K, or a
// modal. While something covers the interface, the browser drops its focus.
export function keepFocus(win) {
  const { document } = win;
  let held = null;
  document.addEventListener("focusin", ({ target }) => (held = target));
  // Left for nothing else, by a click beside it, it isn't held any more. Losing
  // the frame's focus comes a moment later than losing the field's.
  document.addEventListener("focusout", ({ target }) =>
    setTimeout(() => {
      if (held === target && document.hasFocus() && document.activeElement === document.body) held = null;
    }, 100),
  );
  // relay.js says so. A click or Tab from the app needs nothing.
  win.addEventListener("message", (event) => {
    if (event.source !== win.parent || event.data?.marasi !== "focus") return;
    event.stopImmediatePropagation();
    if (document.activeElement === document.body && held?.isConnected) held.focus({ preventScroll: true });
  });
}
