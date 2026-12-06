// Find on a phone or tablet, where there is no ⌘F: a magnifier in an
// editor's top-right corner opens CodeMirror's find panel (editorSearch.js
// styles it), and the panel opens at the editor's top, above the keyboard,
// with fields, buttons and checkboxes sized for a finger. The magnifier
// hides while the panel is open, whose close button sits in the same
// corner. Only the iOS and Android apps (`html.mobile`, lib/platform.js) get
// them; editorTheme() adds them to every editor that takes the app's theme,
// which leaves out the Ledger query box.
import { Prec } from "@codemirror/state";
import { openSearchPanel, search, searchPanelOpen } from "@codemirror/search";
import { EditorView, ViewPlugin } from "@codemirror/view";

const SVG = "http://www.w3.org/2000/svg";

// lucide's "search" icon.
function searchIcon() {
  const svg = document.createElementNS(SVG, "svg");
  for (const [name, value] of Object.entries({
    viewBox: "0 0 24 24",
    width: "16",
    height: "16",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  })) {
    svg.setAttribute(name, value);
  }
  const circle = document.createElementNS(SVG, "circle");
  circle.setAttribute("cx", "11");
  circle.setAttribute("cy", "11");
  circle.setAttribute("r", "8");
  const line = document.createElementNS(SVG, "path");
  line.setAttribute("d", "m21 21-4.3-4.3");
  svg.append(circle, line);
  return svg;
}

/** Whether editors get the find button: the iOS or Android app. */
export const showsFindButton = (root = globalThis.document?.documentElement) =>
  Boolean(root?.classList.contains("mobile"));

const plugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.button = null;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "cm-find-button";
      button.title = "Find";
      button.setAttribute("aria-label", "Find");
      button.dataset.testid = "editor-find";
      button.append(searchIcon());
      // Keep the tap from moving the cursor or the selection, which the find
      // field starts from.
      button.addEventListener("pointerdown", (event) => event.preventDefault());
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openSearchPanel(view);
      });
      view.dom.appendChild(button);
      this.button = button;
      this.sync(view.state);
    }

    update(update) {
      if (this.button) this.sync(update.state);
    }

    sync(state) {
      this.button.hidden = searchPanelOpen(state);
    }

    destroy() {
      this.button?.remove();
    }
  },
);

const surface = (shade, alpha = 1) => `rgb(var(--color-surface-${shade}) / ${alpha})`;

// The button's size and its inset from the editor's corner.
const BUTTON_SIZE = "2.25rem";
const BUTTON_INSET = "0.25rem";

export const findButtonStyles = {
  // The text keeps clear of the button: the content stops short of it, so a
  // long line wraps before it, the hidden-headers bar ends before it, and a
  // line scrolled to its end shows its last characters beside it.
  ".cm-content": { paddingRight: `calc(${BUTTON_SIZE} + 2 * ${BUTTON_INSET})` },
  ".cm-find-button": {
    position: "absolute",
    top: BUTTON_INSET,
    right: BUTTON_INSET,
    zIndex: "250",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    padding: "0",
    border: "none",
    borderRadius: "0",
    cursor: "pointer",
    opacity: "0.85",
    WebkitTapHighlightColor: "transparent",
  },
  ".cm-find-button[hidden]": { display: "none" },
  ".cm-find-button:active": { opacity: "1" },
};

const themes = {
  light: EditorView.theme({
    ...findButtonStyles,
    ".cm-find-button": {
      ...findButtonStyles[".cm-find-button"],
      backgroundColor: surface(100, 0.9),
      color: surface(900),
      boxShadow: `0 0 0 1px ${surface(500, 0.3)}`,
    },
  }),
  dark: EditorView.theme(
    {
      ...findButtonStyles,
      ".cm-find-button": {
        ...findButtonStyles[".cm-find-button"],
        backgroundColor: surface(700, 0.9),
        color: surface(50),
        boxShadow: `0 0 0 1px ${surface(500, 0.4)}`,
      },
    },
    { dark: true },
  ),
};

// The find panel for a finger: 36px fields and buttons, larger checkboxes
// and close button, and a larger find field. Above searchPanelTheme, which
// is Prec.high.
const touchPanel = Prec.highest(
  EditorView.theme({
    ".cm-panel.cm-search": {
      columnGap: "0.5rem",
      rowGap: "0.5rem",
      padding: "0.5rem 2.75rem 0.5rem 0.5rem",
    },
    ".cm-search .cm-textfield": {
      height: "2.25rem",
      flex: "1 1 10rem",
      maxWidth: "none",
      fontSize: "0.875rem",
    },
    ".cm-search .cm-button": { height: "2.25rem", padding: "0 0.875rem", fontSize: "0.8125rem" },
    ".cm-search label": { minHeight: "2.25rem", gap: "0.375rem", fontSize: "0.8125rem" },
    ".cm-search input[type=checkbox]": { width: "1.125rem", height: "1.125rem" },
    ".cm-search button[name=close]": {
      top: "0.5rem",
      right: "0.375rem",
      width: "2.25rem",
      height: "2.25rem",
      fontSize: "1.5rem",
    },
  }),
);

/**
 * Find for a phone or tablet in the app's mode (true in light mode): the
 * button, the panel at the top and its touch sizes. Nothing on the desktop.
 * Without `button` the editor gets the panel only, for an editor whose
 * header carries its own find icon (the Ledger drawer's, editorFind.js).
 */
export const touchFind = (light, mobile = showsFindButton(), button = true) =>
  mobile
    ? [...(button ? [plugin, light ? themes.light : themes.dark] : []), search({ top: true }), touchPanel]
    : [];
