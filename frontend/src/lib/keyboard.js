// The phone's keyboard, which covers the page without resizing it. Two root
// variables say how much, for the sheets that must stay clear of it
// (app.css): `--keyboard-height`, from the bottom of the page, and
// `--keyboard-scroll`, how far iOS slid the page up under the status bar.
// Android's MainActivity sets the first itself, and never slides the page.

/** Less than this is no keyboard. */
const KEYBOARD_MIN_PX = 120;

const HEIGHT = "--keyboard-height";
const SCROLL = "--keyboard-scroll";

/**
 * What the visual viewport `{height, offsetTop}` says of a page `pageHeight`
 * high, in px: `{up, height, scroll}`. The viewport already ends above the
 * field bar (the arrows and the tick) that iOS floats over the keyboard.
 * `height` can be 0 with the keyboard up, once iOS slid the page by all of it.
 */
export function keyboardOf({ height, offsetTop }, pageHeight) {
  if (pageHeight - height <= KEYBOARD_MIN_PX) return { up: false, height: 0, scroll: 0 };
  return { up: true, height: Math.max(0, pageHeight - height - offsetTop), scroll: Math.max(0, offsetTop) };
}

/**
 * Keeps the variables current on iOS, and on both phones the focused field
 * of a modal in view once the keyboard has made it shorter. Returns a
 * function that stops it.
 */
export function followKeyboard(platform, win = window) {
  const { document: doc, visualViewport: viewport } = win;
  const root = doc.documentElement;
  const measure = () => {
    const { height, scroll } = keyboardOf(viewport, Math.max(root.clientHeight, win.innerHeight));
    root.style.setProperty(HEIGHT, `${height}px`);
    root.style.setProperty(SCROLL, `${scroll}px`);
  };
  const measures = platform === "ios" && viewport;
  if (measures) {
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
  }

  let shown = "";
  const observer = new win.MutationObserver(() => {
    const height = root.style.getPropertyValue(HEIGHT);
    const up = parseFloat(height) > 0 || parseFloat(root.style.getPropertyValue(SCROLL)) > 0;
    if (`${up} ${height}` === shown) return;
    shown = `${up} ${height}`;
    const field = doc.activeElement;
    if (up && field?.closest?.(".modal-backdrop")) field.scrollIntoView({ block: "nearest" });
  });
  observer.observe(root, { attributes: true, attributeFilter: ["style"] });
  return () => {
    observer.disconnect();
    if (!measures) return;
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    root.style.removeProperty(HEIGHT);
    root.style.removeProperty(SCROLL);
  };
}
