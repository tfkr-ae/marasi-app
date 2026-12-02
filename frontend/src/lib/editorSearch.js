// The find panel (⌘F) in the app's look rather than CodeMirror's: the
// app's font and surfaces, square fields, and buttons in the primary variant
// (ghost in light mode, filled in dark, as primaryVariant in
// launchpad/format.js). It restyles @codemirror/search's own panel through
// its class names, so the panel's keys and behaviour stay CodeMirror's.
// `searchPanelTheme(light)` takes the app's mode ($modeCurrent), as the
// editors pick githubLight or oneDark.
import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const surface = (shade, alpha = 1) => `rgb(var(--color-surface-${shade}) / ${alpha})`;
const primary = (shade, alpha = 1) => `rgb(var(--color-primary-${shade}) / ${alpha})`;

const common = {
  ".cm-panels": {
    fontFamily: "var(--theme-font-family-base)",
    fontSize: "0.6875rem",
  },

  ".cm-panel.cm-search": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: "0.375rem",
    rowGap: "0.25rem",
    padding: "0.375rem 2rem 0.375rem 0.5rem",
  },
  // CodeMirror breaks the replace row off with a <br>; a full-width break
  // does the same in the flex row.
  ".cm-panel.cm-search br": { flexBasis: "100%", height: "0", content: '""' },
  ".cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label": {
    margin: "0",
  },

  ".cm-search .cm-textfield": {
    height: "1.5rem",
    flex: "1 1 8rem",
    minWidth: "6rem",
    maxWidth: "18rem",
    padding: "0 0.5rem",
    fontSize: "0.6875rem",
    fontFamily: "var(--theme-font-family-base)",
    borderRadius: "0",
    outline: "none",
    color: "inherit",
  },
  ".cm-search .cm-textfield:focus": { borderColor: primary(500), boxShadow: "none", outline: "none" },
  ".cm-searchMatch": { outline: "none", borderRadius: "0" },
  ".cm-searchMatch-selected": { outline: `1px solid ${primary(500)}` },

  ".cm-search .cm-button": {
    height: "1.5rem",
    padding: "0 0.625rem",
    fontSize: "0.6875rem",
    fontFamily: "var(--theme-font-family-base)",
    textTransform: "capitalize",
    border: "none",
    borderRadius: "0",
    backgroundImage: "none",
    cursor: "pointer",
  },
  ".cm-search .cm-button:active": { backgroundImage: "none" },

  ".cm-search label": {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.25rem",
    fontSize: "0.6875rem",
    textTransform: "capitalize",
    cursor: "pointer",
  },
  ".cm-search input[type=checkbox]": {
    width: "0.75rem",
    height: "0.75rem",
    borderRadius: "0",
    accentColor: primary(500),
  },

  ".cm-search button[name=close]": {
    top: "0.375rem",
    right: "0.5rem",
    width: "1.5rem",
    height: "1.5rem",
    fontSize: "1rem",
    lineHeight: "1",
    color: "inherit",
    opacity: "0.6",
    cursor: "pointer",
  },
  ".cm-search button[name=close]:hover": { opacity: "1" },
};

const lightOnly = {
  ".cm-panels": { backgroundColor: surface(50), color: surface(900) },
  ".cm-panels-top": { borderBottom: `1px solid ${surface(500, 0.3)}` },
  ".cm-panels-bottom": { borderTop: `1px solid ${surface(500, 0.3)}` },
  ".cm-search .cm-textfield": { backgroundColor: "white", border: `1px solid ${surface(500, 0.35)}` },
  ".cm-search .cm-button": { backgroundColor: primary(500, 0.2), color: surface(900) },
  ".cm-search .cm-button:hover": { backgroundColor: primary(200) },
  ".cm-searchMatch": { backgroundColor: "rgb(var(--color-warning-500) / 0.3)" },
  ".cm-searchMatch-selected": { backgroundColor: primary(500, 0.35) },
};

const darkOnly = {
  ".cm-panels": { backgroundColor: surface(800), color: surface(50) },
  ".cm-panels-top": { borderBottom: `1px solid ${surface(500, 0.4)}` },
  ".cm-panels-bottom": { borderTop: `1px solid ${surface(500, 0.4)}` },
  ".cm-search .cm-textfield": { backgroundColor: surface(900), border: `1px solid ${surface(500, 0.45)}` },
  ".cm-search .cm-button": { backgroundColor: primary(500), color: "rgb(var(--on-primary))" },
  ".cm-search .cm-button:hover": { filter: "brightness(1.1)" },
  ".cm-searchMatch": { backgroundColor: "rgb(var(--color-warning-500) / 0.22)" },
  ".cm-searchMatch-selected": { backgroundColor: primary(500, 0.55) },
};

// Each selector's mode styles join its shared ones.
const withMode = (only) => {
  const spec = { ...common };
  for (const [selector, style] of Object.entries(only)) spec[selector] = { ...spec[selector], ...style };
  return spec;
};

// Above the editor's theme, which styles matches too (oneDark outlines them).
const themes = {
  light: Prec.high(EditorView.theme(withMode(lightOnly))),
  dark: Prec.high(EditorView.theme(withMode(darkOnly), { dark: true })),
};

/** The find panel's theme for the app's mode: true in light mode. */
export const searchPanelTheme = (light) => (light ? themes.light : themes.dark);
