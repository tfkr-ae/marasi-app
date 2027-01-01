// Keeps an interface's view where its element is on the app's page. A view
// lies over the page, which can't draw anything on top of it. So a toast or a
// floating CodeMirror popup gets a hole in the view, and while a menu, a
// dialog or a sheet is open the view goes right behind the page, which is
// see-through there.

/** What covers a view whole while it is there. */
export const COVERS = "dialog[open], .modal-backdrop, .drawer-backdrop, .bottom-bar-backdrop, .lp-dock.dock-pull, [data-covers-page]";
/** What gets a hole. */
export const OVER = ".snackbar-wrapper [data-testid=toast], .cm-tooltip";
/** How long after a change the page may still move. */
const SETTLE_MS = 500;
/** How long after a view was placed over the page it surely is. Before that, the page being see-through would show what is behind it. */
const OVER_MS = 100;

const boxOf = ({ left, top, right, bottom }) => [left, top, right, bottom].map((n) => Math.round(n * 100) / 100);
const cut = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const isEmpty = ([left, top, right, bottom]) => right <= left || bottom <= top;

/** The parts of `rect` that boxes of `others` cover, relative to it. */
export const holesIn = (rect, others) =>
  others
    .map((other) => cut(rect, other))
    .filter((hole) => !isEmpty(hole))
    .map(([left, top, right, bottom]) => [left - rect[0], top - rect[1], right - rect[0], bottom - rect[1]]);

// The page's colour, while a view is on screen: the page itself has none then
// (app.css), and this leaves out where the view is.
const backdrops = new WeakMap();
function pageBackdrop(doc = document) {
  let backdrop = backdrops.get(doc);
  if (!backdrop) {
    backdrop = Object.assign(doc.createElement("div"), { className: "page-backdrop" });
    doc.body.prepend(backdrop);
    backdrops.set(doc, backdrop);
  }
  return backdrop;
}
/** The app's page's colour. */
export const pageColour = () => getComputedStyle(pageBackdrop()).backgroundColor;

/** The path of a page without `view`, but with the `holes` in it (holesIn). */
export function pathAround(view, holes) {
  const [x, y] = view;
  const box = ([left, top, right, bottom]) => `M${left} ${top}H${right}V${bottom}H${left}Z`;
  const inPage = holes.map(([left, top, right, bottom]) => [left + x, top + y, right + x, bottom + y]);
  // Not evenodd: two holes may overlap.
  const reversed = ([left, top, right, bottom]) => `M${left} ${top}V${bottom}H${right}V${top}Z`;
  return ["M0 0H99999V99999H0Z", reversed(view), ...inPage.map(box)].join("");
}
// The view the page is see-through for. One shows at a time.
const throughByDoc = new WeakMap();
function seeThrough(doc, view, seen, holes) {
  const through = throughByDoc.get(doc) ?? null;
  if (!seen && through !== view) return;
  throughByDoc.set(doc, seen ? view : null);
  if (seen) pageBackdrop(doc).style.clipPath = `path("${pathAround(seen, holes)}")`;
  doc.documentElement.classList.toggle("see-through", Boolean(seen));
}

function observeTarget(observer, el, doc) {
  if (!el) return;
  observer.observe(el);
  const parent = el.parentElement;
  if (parent && parent !== doc.body && parent !== doc.documentElement) observer.observe(parent);
}

function unobserveTarget(observer, el, doc) {
  if (!el) return;
  observer.unobserve(el);
  const parent = el.parentElement;
  if (parent && parent !== doc.body && parent !== doc.documentElement) observer.unobserve(parent);
}

/**
 * Follows `element` with `view` (views.js). The view shows once `ready()` was
 * called, while `show(true)` holds and `hide(true)` doesn't. `target(next)`
 * re-hosts the same running view onto another container element (such as a
 * Workshop Live Preview slot) without tearing down or reloading it.
 * `onCover()` runs as something comes over it, and `onUncover()` when that is
 * gone. `onShown(now)` says whether it is over the page. Returns those and `stop()`.
 */
export function followPlace(element, view, { onCover = () => {}, onUncover = () => {}, onShown = () => {}, env = {} } = {}) {
  const doc = env.doc ?? document;
  const win = env.win ?? window;
  const ResizeObs = env.ResizeObserver ?? ResizeObserver;
  const MutationObs = env.MutationObserver ?? MutationObserver;
  const raf = env.requestAnimationFrame ?? ((cb) => requestAnimationFrame(cb));
  const cancelRaf = env.cancelAnimationFrame ?? ((id) => cancelAnimationFrame(id));
  const now = env.now ?? (() => performance.now());

  let current = element;
  let isReady = false;
  let shown = false;
  let hidden = false;
  let covered = false;
  let stopped = false;
  let until = 0;
  let frame = 0;
  let sent = "";
  let over = null;
  let isOver = false;
  let placing = 0;

  function send(place) {
    const next = JSON.stringify(place);
    if (next === sent) return;
    sent = next;
    view.place?.(place);
    if (place.shown !== over) onShown((over = place.shown));
  }
  function measure() {
    const rect = boxOf(current.getBoundingClientRect());
    // As much as the page shows of it.
    const pane = current.closest("#content")?.getBoundingClientRect();
    const seen = pane ? cut(rect, boxOf(pane)) : rect;
    const live = isReady && shown && !hidden && !isEmpty(seen);
    const visible = live && !covered;
    const holes = visible ? holesIn(seen, [...doc.querySelectorAll(OVER)].map((e) => boxOf(e.getBoundingClientRect()))) : [];
    // A frame of the page's own needs none of it.
    if (view.place) seeThrough(doc, view, live && (isOver || covered) ? seen : null, holes);
    if (!live) {
      clearTimeout(placing);
      placing = 0;
      isOver = false;
    } else if (!placing) {
      placing = setTimeout(() => {
        isOver = true;
        look();
      }, OVER_MS);
    }
    const [x, y, right, bottom] = isEmpty(seen) ? [0, 0, 0, 0] : seen;
    send({ x, y, width: right - x, height: bottom - y, shown: visible, holes, page: win.innerWidth });
  }

  const isCovered = () => current.closest("[inert]") !== null || doc.querySelector(COVERS) !== null;
  function cover() {
    covered = true;
    onCover();
    measure();
  }
  function uncover() {
    covered = false;
    measure();
    if (shown) onUncover();
  }

  function look() {
    if (stopped) return;
    const isNow = isCovered();
    if (isNow && !covered) cover();
    else if (!isNow && covered) uncover();
    else measure();
  }
  // Until the page has been still for a while: toasts, sheets, and split drags move.
  function run() {
    frame = 0;
    look();
    if (!stopped && now() < until) frame = raf(run);
  }
  function changed() {
    if (!shown || stopped) return;
    until = now() + SETTLE_MS;
    frame ||= raf(run);
  }
  // While dragging a split divider or dock handle, keep rAF synced with the pointer.
  function onPointerMove(event) {
    if (event.buttons) changed();
  }

  const sizes = new ResizeObs(changed);
  observeTarget(sizes, current, doc);
  const nodes = new MutationObs((records) => {
    if (
      Array.isArray(records) &&
      records.length > 0 &&
      records.every((r) => r.type === "attributes" && r.attributeName === "class" && r.target === doc.documentElement)
    ) {
      return;
    }
    changed();
  });
  nodes.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "inert", "style", "class"] });
  const events = [
    [win, "resize", changed],
    [win, "scroll", changed],
    [win, "pointermove", onPointerMove],
    [win.visualViewport, "resize", changed],
    [win.visualViewport, "scroll", changed],
  ];
  for (const [target, type, handler] of events) target?.addEventListener(type, handler, true);

  return {
    ready() {
      isReady = true;
      look();
    },
    show(nowShown) {
      shown = nowShown;
      look();
      changed();
    },
    hide(nowHidden) {
      hidden = nowHidden;
      measure();
    },
    target(nextElement) {
      if (!nextElement || nextElement === current || stopped) return;
      unobserveTarget(sizes, current, doc);
      current = nextElement;
      observeTarget(sizes, current, doc);
      look();
      changed();
    },
    /** Re-measures and re-sends placement even if bounds match (e.g. after foreground resume). */
    refresh() {
      if (stopped) return;
      sent = "";
      look();
      changed();
    },
    stop() {
      stopped = true;
      cancelRaf(frame);
      clearTimeout(placing);
      sizes.disconnect();
      nodes.disconnect();
      for (const [target, type, handler] of events) target?.removeEventListener(type, handler, true);
      send({ x: 0, y: 0, width: 0, height: 0, shown: false, holes: [], page: win.innerWidth });
      seeThrough(doc, view, null);
    },
  };
}
