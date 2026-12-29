// Keeps an interface's view where its element is on the app's page. A view
// lies over the page, which can't draw anything on top of it. So a toast gets a
// hole in the view, and while a menu, a dialog or a sheet is open the view goes
// right behind the page, which is see-through there.

/** What covers a view whole while it is there. */
const COVERS = "dialog[open], .modal-backdrop, .drawer-backdrop, .bottom-bar-backdrop, [data-covers-page]";
/** What gets a hole. */
const OVER = ".snackbar-wrapper [data-testid=toast]";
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
let backdrop = null;
function pageBackdrop() {
  if (!backdrop) {
    backdrop = Object.assign(document.createElement("div"), { className: "page-backdrop" });
    document.body.prepend(backdrop);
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
let through = null;
function seeThrough(view, seen, holes) {
  if (!seen && through !== view) return;
  through = seen ? view : null;
  if (seen) pageBackdrop().style.clipPath = `path("${pathAround(seen, holes)}")`;
  document.documentElement.classList.toggle("see-through", Boolean(seen));
}

/**
 * Follows `element` with `view` (views.js). The view shows once `ready()` was
 * called, while `show(true)` holds and `hide(true)` doesn't. `onCover()` runs as
 * something comes over it, and `onUncover()` when that is gone. `onShown(now)`
 * says whether it is over the page. Returns those and `stop()`.
 */
export function followPlace(element, view, { onCover = () => {}, onUncover = () => {}, onShown = () => {} } = {}) {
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
    const rect = boxOf(element.getBoundingClientRect());
    // As much as the page shows of it.
    const pane = element.closest("#content")?.getBoundingClientRect();
    const seen = pane ? cut(rect, boxOf(pane)) : rect;
    const live = isReady && shown && !hidden && !isEmpty(seen);
    const visible = live && !covered;
    const holes = visible ? holesIn(seen, [...document.querySelectorAll(OVER)].map((e) => boxOf(e.getBoundingClientRect()))) : [];
    // A frame of the page's own needs none of it.
    if (view.place) seeThrough(view, live && (isOver || covered) ? seen : null, holes);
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
    send({ x, y, width: right - x, height: bottom - y, shown: visible, holes, page: window.innerWidth });
  }

  const isCovered = () => element.closest("[inert]") !== null || document.querySelector(COVERS) !== null;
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
    const now = isCovered();
    if (now && !covered) cover();
    else if (!now && covered) uncover();
    else if (!covered) measure();
  }
  // Until the page has been still for a while: toasts and sheets slide.
  function run() {
    frame = 0;
    look();
    if (!stopped && performance.now() < until) frame = requestAnimationFrame(run);
  }
  function changed() {
    if (!shown || stopped) return;
    until = performance.now() + SETTLE_MS;
    frame ||= requestAnimationFrame(run);
  }

  const sizes = new ResizeObserver(changed);
  sizes.observe(element);
  const nodes = new MutationObserver(changed);
  nodes.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "inert", "style"] });
  const events = [
    [window, "resize"],
    [window, "scroll"],
    [window.visualViewport, "resize"],
    [window.visualViewport, "scroll"],
  ];
  for (const [target, type] of events) target?.addEventListener(type, changed, true);

  return {
    ready() {
      isReady = true;
      look();
    },
    show(now) {
      shown = now;
      look();
      changed();
    },
    hide(now) {
      hidden = now;
      measure();
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      clearTimeout(placing);
      sizes.disconnect();
      nodes.disconnect();
      for (const [target, type] of events) target?.removeEventListener(type, changed, true);
      send({ x: 0, y: 0, width: 0, height: 0, shown: false, holes: [], page: window.innerWidth });
      seeThrough(view, null);
    },
  };
}
