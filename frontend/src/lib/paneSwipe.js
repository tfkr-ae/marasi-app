// A horizontal swipe between side-by-side panes shown one at a time on a
// phone (the Launchpad's Request | Response | Note). It pages with the
// Ledger drawer's thresholds (drawerSwipe.js), so both feel the same. A
// right swipe on the first pane can go to the page's sidebar instead
// (`pullLeft`, dockSwipe.js). Plain JS for node --test; `swipePanes` is the
// action that drives it from touch events.

import { AXIS_LOCK, DISTANCE, FLICK_MIN, FLICK_V } from "./ledger/drawerSwipe.js";
import { editorSelectionHeld } from "./editorSelection.js";

/** How much a drag past the first or last pane still moves it (rubber band). */
export const EDGE_RESISTANCE = 0.25;

/** Starts a gesture at a touch. */
export function beginPager({ x, y, time = 0 }) {
  return { axis: null, startX: x, startY: y, lastX: x, lastTime: time, velocityX: 0, dx: 0 };
}

/**
 * Follows a move. Locks to an axis after AXIS_LOCK px; a vertical gesture
 * is left to the page (native scrolling). `preventDefault` says whether
 * the move belongs to the pager.
 */
export function movePager(gesture, { x, y, time = 0 }) {
  if (!gesture || gesture.axis === "y") return { gesture, preventDefault: false };
  let { velocityX, lastX, lastTime, axis } = gesture;
  const dt = time - lastTime;
  if (dt > 0) {
    velocityX = velocityX * 0.3 + ((x - lastX) / dt) * 0.7;
    lastX = x;
    lastTime = time;
  }
  const dx = x - gesture.startX;
  const dy = y - gesture.startY;
  if (!axis) {
    if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) {
      return { gesture: { ...gesture, velocityX, lastX, lastTime }, preventDefault: false };
    }
    axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
  }
  if (axis === "y") return { gesture: { ...gesture, axis, velocityX, lastX, lastTime }, preventDefault: false };
  return { gesture: { ...gesture, axis, dx, velocityX, lastX, lastTime }, preventDefault: true };
}

/** The pane index a gesture settles on, from `index` of `count` panes. */
export function endPager(gesture, index, count) {
  if (!gesture || gesture.axis !== "x") return index;
  const { dx, velocityX: vx } = gesture;
  if (-dx >= DISTANCE || (-dx >= FLICK_MIN && vx <= -FLICK_V)) return Math.min(count - 1, index + 1);
  if (dx >= DISTANCE || (dx >= FLICK_MIN && vx >= FLICK_V)) return Math.max(0, index - 1);
  return index;
}

/** How far, in px, the panes follow the finger: damped past either end. */
export function dragOffset(gesture, index, count) {
  if (!gesture || gesture.axis !== "x") return 0;
  const { dx } = gesture;
  const pastStart = index === 0 && dx > 0;
  const pastEnd = index === count - 1 && dx < 0;
  return pastStart || pastEnd ? dx * EDGE_RESISTANCE : dx;
}

/**
 * Whether the Logbook record's phone tabs (Writeup | Evidence | Details)
 * take a horizontal swipe of sign `dx` that started `on`:
 * - "stepper" (the request stepper or its list), "field" (a text field) or
 *   "sheet" (the full-screen evidence): no, those keep their own swipe;
 * - "panes" (the request's Request | Response | Note, at `paneIndex` of
 *   `paneCount`): only rightward from the first pane or leftward from the
 *   last, so the panes page first;
 * - anywhere else: yes.
 */
export function tabsTakeSwipe({ on, dx, paneIndex = 0, paneCount = 1 }) {
  if (on === "stepper" || on === "field" || on === "sheet") return false;
  if (on === "panes") return dx > 0 ? paneIndex === 0 : paneIndex >= paneCount - 1;
  return true;
}

/**
 * Whether the request's panes (at `paneIndex` of `paneCount`) take a
 * horizontal swipe of sign `dx`. Inside the Logbook record's phone tabs
 * (`inTabs`) they leave the tabs the swipes the tabs take (tabsTakeSwipe),
 * so only one pager moves; elsewhere they take every swipe.
 */
export function panesTakeSwipe({ dx, paneIndex = 0, paneCount = 1, inTabs = false }) {
  return !inTabs || !tabsTakeSwipe({ on: "panes", dx, paneIndex, paneCount });
}

/**
 * Svelte action: pages between `count` panes inside `node` on a horizontal
 * swipe while `enabled()` holds. The pane on show is the caller's (`index`);
 * a settled swipe calls `onChange(next)`. While dragging, `node` carries
 * `data-swiping` and the `--swipe-dx` CSS variable, which its CSS adds to
 * the panes' resting transform. With `pullLeft` (a Dock's `pullHandoff`),
 * a right swipe on the first pane is offered to it first, and while it
 * takes the swipe the panes stay put. With `takes(dx, target)`, a swipe
 * whose axis locks sideways is left alone unless it returns true for the
 * drag's direction and the element the touch started on (the Logbook
 * record's tabs, `tabsTakeSwipe`), so a pager inside keeps its own swipe.
 * While text is selected in an editor inside `node`, no swipe starts, so
 * the touch can change the selection (editorSelection.js).
 */
export function swipePanes(node, params) {
  let options = params;
  let gesture = null;
  let frame = 0;
  // Whether the page's sidebar took this swipe (null: not yet asked).
  let handoff = null;
  let startTarget = null;
  // Whether `takes` let this pager have the swipe (null: not yet asked).
  let taken = null;

  const paint = () => {
    frame = 0;
    node.style.setProperty("--swipe-dx", `${dragOffset(gesture, options.index, options.count)}px`);
  };
  const reset = () => {
    if (handoff) options.pullLeft?.cancel();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    gesture = null;
    handoff = null;
    startTarget = null;
    taken = null;
    delete node.dataset.swiping;
    node.style.removeProperty("--swipe-dx");
  };

  function onStart(event) {
    if (event.touches.length !== 1 || !(options.enabled?.() ?? true) || editorSelectionHeld(node)) return reset();
    const touch = event.touches[0];
    gesture = beginPager({ x: touch.clientX, y: touch.clientY, time: performance.now() });
    startTarget = event.target;
  }
  function onMove(event) {
    if (!gesture || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const step = movePager(gesture, { x: touch.clientX, y: touch.clientY, time: performance.now() });
    gesture = step.gesture;
    if (!step.preventDefault) return;
    // A long press that selected text mid-touch keeps extending it.
    if (taken === null) taken = !editorSelectionHeld(node) && (options.takes ? !!options.takes(gesture.dx, startTarget) : true);
    if (!taken) return reset();
    if (event.cancelable) event.preventDefault();
    if (handoff === null) {
      handoff = options.index === 0 && gesture.dx > 0 && !!options.pullLeft?.move(gesture);
    } else if (handoff) {
      options.pullLeft.move(gesture);
    }
    if (handoff) return;
    node.dataset.swiping = "";
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function onEnd() {
    if (!gesture) return;
    if (handoff) {
      const finished = gesture;
      handoff = null;
      options.pullLeft.end(finished);
      return reset();
    }
    const next = endPager(gesture, options.index, options.count);
    reset();
    if (next !== options.index) options.onChange?.(next);
  }

  const passive = { passive: true };
  // Not passive: a horizontal drag cancels the editors' own scrolling.
  const active = { passive: false };
  node.addEventListener("touchstart", onStart, passive);
  node.addEventListener("touchmove", onMove, active);
  node.addEventListener("touchend", onEnd, passive);
  const cancel = () => reset();
  node.addEventListener("touchcancel", cancel, passive);
  return {
    update(next) {
      options = next;
    },
    destroy() {
      reset();
      node.removeEventListener("touchstart", onStart, passive);
      node.removeEventListener("touchmove", onMove, active);
      node.removeEventListener("touchend", onEnd, passive);
      node.removeEventListener("touchcancel", cancel, passive);
    },
  };
}
