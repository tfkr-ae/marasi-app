// Registry for temporarily re-hosting a rig's single mounted interface into an
// arbitrary preview slot element (such as Workshop's Live Preview pane) without
// tearing down or reloading its native web view or iframe (ADR
// 2026-12-29-workshop-rehosts-the-running-rig-interface).
import { writable } from "svelte/store";

const SETTLE_MS = 500;

const boxOf = ({ left, top, right, bottom }) => [left, top, right, bottom].map((n) => Math.round(n * 100) / 100);
const cut = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

/**
 * Holds the single active preview slot claim `{ id, element, token } | null`.
 * Claiming a new slot atomically replaces any prior claim; releasing is
 * token-guarded so an unmounting component never clobbers a newer claim.
 */
export function createInterfaceHostRegistry() {
  let state = null;
  const store = writable(null);
  const reloadListeners = new Set();

  function set(next) {
    state = next;
    store.set(next);
  }

  return {
    subscribe: store.subscribe,
    /** Claims rig `id`'s interface to render inside `element`. Returns an idempotent `release()` function. */
    claim(id, element) {
      if (!id || !element) return () => {};
      const token = Symbol("interface-host");
      set({ id, element, token });
      return () => {
        if (state?.token === token) set(null);
      };
    },
    /** Clears any active slot claim. */
    clear() {
      if (state) set(null);
    },
    /** Subscribes to explicit reload requests (e.g. from Workshop Live Preview). */
    onReload(fn) {
      reloadListeners.add(fn);
      return () => reloadListeners.delete(fn);
    },
    /** Requests a clean reload of rig `id`'s single mounted InterfacePage. */
    requestReload(id) {
      if (!id) return;
      for (const fn of reloadListeners) fn(id);
    },
  };
}

/** App-wide preview slot registry read by `InterfacePages.svelte`. */
export const interfaceHost = createInterfaceHostRegistry();

/**
 * Resolves whether rig `id`'s single mounted interface is active and where it
 * should render. Visiting the rig's full rail page (`railActive`) always takes
 * precedence over a preview slot.
 */
export function hostFor(slotState, id, railActive) {
  if (railActive) return { active: true, slot: null };
  if (slotState && slotState.id === id && slotState.element) {
    return { active: true, slot: slotState.element };
  }
  return { active: false, slot: null };
}

/**
 * Tracks a preview slot element's visible rectangle (clipped to `#content`)
 * smoothly via `requestAnimationFrame` so non-native UI (approval prompt,
 * reload states, and server-build iframes) stays aligned with the slot without
 * reparenting the DOM. Returns a `stop()` cleanup function.
 */
export function followSlotRect(slot, onRect, env = {}) {
  const doc = env.doc ?? document;
  const win = env.win ?? window;
  const ResizeObs = env.ResizeObserver ?? ResizeObserver;
  const MutationObs = env.MutationObserver ?? MutationObserver;
  const raf = env.requestAnimationFrame ?? ((cb) => requestAnimationFrame(cb));
  const cancelRaf = env.cancelAnimationFrame ?? ((id) => cancelAnimationFrame(id));
  const now = env.now ?? (() => performance.now());

  let stopped = false;
  let frame = 0;
  let until = 0;
  let last = "";

  function measure() {
    if (stopped) return;
    const rect = boxOf(slot.getBoundingClientRect());
    const pane = slot.closest("#content")?.getBoundingClientRect();
    const [left, top, right, bottom] = pane ? cut(rect, boxOf(pane)) : rect;
    const width = Math.max(0, Math.round((right - left) * 100) / 100);
    const height = Math.max(0, Math.round((bottom - top) * 100) / 100);
    const next = { x: left, y: top, width, height };
    const key = `${next.x},${next.y},${next.width},${next.height}`;
    if (key === last) return;
    last = key;
    onRect(next);
  }

  function run() {
    frame = 0;
    measure();
    if (!stopped && now() < until) frame = raf(run);
  }

  function changed() {
    if (stopped) return;
    until = now() + SETTLE_MS;
    frame ||= raf(run);
  }

  function onPointerMove(event) {
    if (event.buttons) changed();
  }

  const sizes = new ResizeObs(changed);
  sizes.observe(slot);
  if (slot.parentElement && slot.parentElement !== doc.body && slot.parentElement !== doc.documentElement) {
    sizes.observe(slot.parentElement);
  }
  const nodes = new MutationObs(changed);
  nodes.observe(doc.documentElement, { subtree: true, attributes: true, attributeFilter: ["style"] });

  const events = [
    [win, "resize", changed],
    [win, "scroll", changed],
    [win, "pointermove", onPointerMove],
    [win.visualViewport, "resize", changed],
    [win.visualViewport, "scroll", changed],
  ];
  for (const [target, type, handler] of events) target?.addEventListener(type, handler, true);

  measure();

  return () => {
    stopped = true;
    cancelRaf(frame);
    sizes.disconnect();
    nodes.disconnect();
    for (const [target, type, handler] of events) target?.removeEventListener(type, handler, true);
  };
}
