// The app's gestures, made inside an interface on a phone: the app sees no
// touch of a frame's. The SDK tells of the two-finger swipe down on the port
// the extension's code can't reach (sdk/presses.js), and only as real fingers
// lift. `mount.wasUsed()` would be no help: iOS counts a tap as use, not a
// swipe. An extension can still make the app take a real tap for the swipe, so
// one touch opens the menu at most once.
export const touch = {
  start(mount) {
    const onSwipe = ({ data }) => {
      if (data === "swipe" && mount.extension() !== null && mount.isShown()) mount.app.touch.openMenu();
    };
    mount.presses.addEventListener("message", onSwipe);
    const stop = mount.app.touch.mobile.subscribe((mobile) => mount.push("touch", "mobile", mobile));
    return () => {
      stop();
      mount.presses.removeEventListener("message", onSwipe);
    };
  },
};
