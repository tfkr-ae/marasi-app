// The app's gestures, made inside an interface on a phone: the app sees no
// touch of a frame's. The interface says when two fingers went down, which
// opens the Marasi menu, but the browser has to say that it was just used.
import { refuse } from "../refusal.js";

export const touch = {
  start: (mount) => mount.app.touch.mobile.subscribe((mobile) => mount.push("touch", "mobile", mobile)),
  operations: {
    "touch.menu": {
      permission: null,
      async run(mount) {
        if (!(await mount.wasUsed()) || !mount.isShown()) throw refuse("needs_click", "The menu opens only for a swipe");
        mount.app.touch.openMenu();
      },
    },
  },
};
