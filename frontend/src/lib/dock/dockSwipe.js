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

/** How far, in px, the panel opens past the strip before the strip has faded out. */
export const STRIP_FADE = 96;

/**
 * A pull on a wide screen (an unfolded or landscape tablet), where the open
 * panel sits beside the page instead of over it: the panel pushes the page
 * aside as it opens, sliding out from under the strip, which fades away.
 * Returns how many px the strip and panel take (`shown`, from `strip` to
 * `panel`), the strip's opacity, and the panel's offset into its edge
 * (`hidden`: the px still off screen, for a negative margin and a clip).
 * `settle` ("open" or "closed") is where a released pull comes to rest.
 */
export function pushReveal(mode, dx, { strip, panel, settle = null }) {
  const start = mode === "open" ? strip : panel;
  const target = settle === "open" ? panel : settle === "closed" ? strip : start + dx;
  const shown = Math.max(strip, Math.min(panel, target));
  const stripOpacity = Math.max(0, Math.min(1, 1 - (shown - strip) / STRIP_FADE));
  return { shown, hidden: panel - shown, stripOpacity };
}

/**
 * The inline styles for a wide pull's `reveal` (pushReveal) on a panel at
 * the page's "left" or "right" edge, laid out beside its `strip`-wide strip
 * (strip first on the left, panel first on the right): the panel tucks
 * under the strip by a negative margin and is clipped at the edge, and the
 * strip, drawn above it, fades. `transitionMs` animates a settling pull.
 */
export function pushStyles(reveal, side, strip, transitionMs = 0) {
  const ease = transitionMs ? `${transitionMs}ms ease-out` : "";
  const inset = side === "left" ? `0 0 0 ${reveal.hidden}px` : `0 ${reveal.hidden}px 0 0`;
  const panel =
    `position: relative; z-index: 10; margin-${side}: ${-reveal.hidden - strip}px; clip-path: inset(${inset});` +
    (ease ? ` transition: margin-${side} ${ease}, clip-path ${ease};` : "");
  const stripStyle =
    `position: relative; z-index: 20; opacity: ${reveal.stripOpacity};` + (ease ? ` transition: opacity ${ease};` : "");
  return { panel, strip: stripStyle };
}

/**
 * The inline styles for a wide pull's `reveal` (pushReveal) on a panel
 * drawn over the page at its "left" or "right" edge instead of beside it
 * (the Ledger drawer's columns on a touch screen): the page keeps its width
 * and the panel slides in over it, from fully off its edge (the strip's
 * width shown) to fully in (the panel's). Returns the panel's style and
 * how far it is in (`progress`, 0 to 1) for a scrim. `transitionMs`
 * animates a settling pull.
 */
export function overlayStyles(reveal, side, { strip, panel }, transitionMs = 0) {
  const span = Math.max(1, panel - strip);
  const progress = Math.max(0, Math.min(1, (reveal.shown - strip) / span));
  const offset = Math.round(panel * (1 - progress));
  const x = side === "left" ? -offset : offset;
  const style =
    `transform: translate3d(${x}px, 0, 0);` + (transitionMs ? ` transition: transform ${transitionMs}ms ease-out;` : "");
  return { panel: style, progress };
}
