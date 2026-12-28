// The phone's keyboard, which covers the page without resizing it. Two root
// variables say how much, for the sheets that must stay clear of it
// (app.css): `--keyboard-height`, from the bottom of the page, and
// `--keyboard-scroll`, how far iOS slid the page up under the status bar.
// Android's MainActivity sets the first itself, and never slides the page.

/** iOS floats its field bar (the arrows and the tick) over the page, above the keyboard. */
const FIELD_BAR_PX = 64;
/** Less than this is no keyboard. */
const KEYBOARD_MIN_PX = 120;

const HEIGHT = "--keyboard-height";
const SCROLL = "--keyboard-scroll";

/** What the visual viewport `{height, offsetTop}` says of a page `pageHeight` high, in px: `{height, scroll}`. */
export function keyboardOf({ height, offsetTop }, pageHeight) {
  if (pageHeight - height <= KEYBOARD_MIN_PX) return { height: 0, scroll: 0 };
  return { height: Math.max(0, pageHeight - height - offsetTop) + FIELD_BAR_PX, scroll: Math.max(0, offsetTop) };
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
    if (height === shown) return;
    shown = height;
    const field = doc.activeElement;
    if (parseFloat(height) > 0 && field?.closest?.(".modal-backdrop")) field.scrollIntoView({ block: "nearest" });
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
