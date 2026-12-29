// Keeps an interface's view where its element is on the app's page. A view
// lies over the page, which can't draw anything on top of it. So a toast gets a
// hole in the view, and while a menu, a dialog or a sheet is open the view goes
// behind the page, which shows a picture of it meanwhile.

/** What covers a view whole while it is there. */
const COVERS = "dialog[open], .modal-backdrop, .drawer-backdrop, .bottom-bar-backdrop, [data-covers-page]";
/** What gets a hole. */
const OVER = ".snackbar-wrapper [data-testid=toast]";
/** How long after a change the page may still move. */
const SETTLE_MS = 500;
/** How long the view waits for its picture before it goes behind the page. A stuck one gives none. */
const PICTURE_MS = 250;

const boxOf = ({ left, top, right, bottom }) => [left, top, right, bottom].map((n) => Math.round(n * 100) / 100);
const cut = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const isEmpty = ([left, top, right, bottom]) => right <= left || bottom <= top;

/** The parts of `rect` that boxes of `others` cover, relative to it. */
export const holesIn = (rect, others) =>
  others
    .map((other) => cut(rect, other))
    .filter((hole) => !isEmpty(hole))
    .map(([left, top, right, bottom]) => [left - rect[0], top - rect[1], right - rect[0], bottom - rect[1]]);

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
  let picture = null;

  function send(place) {
    const next = JSON.stringify(place);
    if (next === sent) return;
    sent = next;
    view.place(place);
    if (place.shown !== over) onShown((over = place.shown));
  }
  function measure() {
    const rect = boxOf(element.getBoundingClientRect());
    // As much as the page shows of it.
    const pane = element.closest("#content")?.getBoundingClientRect();
    const seen = pane ? cut(rect, boxOf(pane)) : rect;
    const visible = isReady && shown && !hidden && !covered && !isEmpty(seen);
    const holes = visible ? holesIn(seen, [...document.querySelectorAll(OVER)].map((e) => boxOf(e.getBoundingClientRect()))) : [];
    const [x, y, right, bottom] = isEmpty(seen) ? [0, 0, 0, 0] : seen;
    send({ x, y, width: right - x, height: bottom - y, shown: visible, holes, page: window.innerWidth });
  }

  const isCovered = () => element.closest("[inert]") !== null || document.querySelector(COVERS) !== null;
  let covers = 0;
  async function cover() {
    covered = true;
    const mine = ++covers;
    const still = () => !stopped && covered && mine === covers;
    onCover();
    if (!shown || !isReady || hidden) return measure();
    const taken = view.picture().then(
      async (address) => {
        if (!address || !still()) return;
        const image = Object.assign(document.createElement("img"), { src: address, alt: "" });
        image.style.cssText = "display:block;width:100%;height:100%;object-fit:fill";
        await image.decode().catch(() => {});
        if (!still()) return;
        picture = image;
        element.append(image);
      },
      () => {},
    );
    // One that comes later still goes under what covers it.
    await Promise.race([taken, new Promise((done) => setTimeout(done, PICTURE_MS))]);
    if (still()) measure();
  }
  function uncover() {
    covered = false;
    measure();
    const old = picture;
    picture = null;
    // The view is over it by then.
    setTimeout(() => old?.remove(), 100);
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
      sizes.disconnect();
      nodes.disconnect();
      for (const [target, type] of events) target?.removeEventListener(type, changed, true);
      send({ x: 0, y: 0, width: 0, height: 0, shown: false, holes: [], page: window.innerWidth });
      picture?.remove();
    },
  };
}
