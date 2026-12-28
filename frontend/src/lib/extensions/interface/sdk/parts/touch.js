// What a phone needs inside an interface: the app's two-finger swipe down, and
// the field in use kept clear of the keyboard. It adds nothing to
// `window.marasi`.
import { isEditable } from "../../../../keybindings/gate.js";
import { installTwoFingerSwipeDown } from "../../../../touch.js";

/** Tells the app of two fingers swiped down, once they are up: that is when the browser counts them as use. */
function passSwipes(link, win) {
  let swiped = false;
  const stop = installTwoFingerSwipeDown(win, () => (swiped = true));
  const onEnd = ({ touches }) => {
    if (!swiped || touches.length) return;
    swiped = false;
    link.request("touch.menu").catch(() => {});
  };
  const onCancel = () => (swiped = false);
  win.addEventListener("touchend", onEnd);
  win.addEventListener("touchcancel", onCancel);
  return () => {
    stop();
    win.removeEventListener("touchend", onEnd);
    win.removeEventListener("touchcancel", onCancel);
  };
}

/** The app makes the interface shorter as the keyboard comes up, which can leave the field in use below its edge. */
function keepFieldInView(win) {
  const onResize = () => {
    const field = win.document.activeElement;
    if (field && isEditable(field)) field.scrollIntoView({ block: "nearest" });
  };
  win.addEventListener("resize", onResize);
  return () => win.removeEventListener("resize", onResize);
}

export function touch(link, win) {
  let stops = [];
  link.onPush("touch", "mobile", (mobile) => {
    for (const stop of stops) stop();
    stops = mobile ? [passSwipes(link, win), keepFieldInView(win)] : [];
  });
  return {};
}
