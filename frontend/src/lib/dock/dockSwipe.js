// A horizontal swipe that opens or closes a page's sidebar (Dock) on a
// phone: a right swipe from the collapsed strip on the screen's left opens
// it, a left swipe on the open sidebar closes it, and the sidebar follows
// the finger. The Launchpad also hands it a right swipe on its Request
// pane (paneSwipe.js), so one motion moves from the sidebar to Request,
// Response and Note. It commits with the Ledger drawer's thresholds
// (drawerSwipe.js). Plain JS for node --test.

import { DISTANCE, FLICK_MIN, FLICK_V } from "../ledger/drawerSwipe.js";

/**
 * The pull a locked horizontal gesture (paneSwipe.js's movePager) starts:
 * "open" for a right swipe on the collapsed dock, "close" for a left swipe
 * on the open one, else null (the swipe is not the dock's).
 */
export function pullMode(gesture, collapsed) {
  if (!gesture || gesture.axis !== "x" || !gesture.dx) return null;
  if (collapsed) return gesture.dx > 0 ? "open" : null;
  return gesture.dx < 0 ? "close" : null;
}

/** Whether the pull, released, opens (for "open") or closes (for "close") the dock. */
export function pullCommits(mode, gesture) {
  if (!gesture || gesture.axis !== "x") return false;
  const { dx, velocityX: vx } = gesture;
  if (mode === "open") return dx >= DISTANCE || (dx >= FLICK_MIN && vx >= FLICK_V);
  if (mode === "close") return -dx >= DISTANCE || (-dx >= FLICK_MIN && vx <= -FLICK_V);
  return false;
}

/**
 * The dock panel's CSS transform for a pull `dx` px in, or for where a
 * released pull settles ("open" or "closed"). The panel's own width is
 * 100%, so it follows the finger at any width.
 */
export function pullTransform(mode, dx, settle = null) {
  if (settle === "open") return "translate3d(0, 0, 0)";
  if (settle === "closed") return "translate3d(-100%, 0, 0)";
  const shift = mode === "open" ? `calc(-100% + ${Math.max(0, dx)}px)` : `${Math.min(0, dx)}px`;
  return `translate3d(max(-100%, min(0px, ${shift})), 0, 0)`;
}
