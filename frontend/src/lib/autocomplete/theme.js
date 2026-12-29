// Square-edged, two-column CodeMirror autocomplete popup theme using the app's
// tfkrTheme tokens (rgb(var(--color-*))) and rem text sizes.
import { Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

const surface = (shade, alpha = 1) => `rgb(var(--color-surface-${shade}) / ${alpha})`;
const primary = (shade, alpha = 1) => `rgb(var(--color-primary-${shade}) / ${alpha})`;

const common = {
  ".cm-tooltip": {
    borderRadius: "0",
    fontFamily: "var(--theme-font-family-base)",
    fontSize: "0.75rem",
    // DESIGN.md Panel shadow token (popovers / menus)
    boxShadow: "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
  },
  ".cm-tooltip.cm-tooltip-autocomplete": {
    borderRadius: "0",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul": {
    fontFamily: "var(--theme-font-family-mono, ui-monospace, SFMono-Regular, Menlo, monospace)",
    fontSize: "0.6875rem",
    maxHeight: "16rem",
    minWidth: "20rem",
    maxWidth: "34rem",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "0.75rem",
    padding: "0.25rem 0.5rem",
    lineHeight: "1.4",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li > .cm-completionIcon": {
    flexShrink: "0",
    opacity: "0.7",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li > .cm-completionLabel": {
    flexShrink: "0",
    fontWeight: "600",
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li > .cm-completionDetail": {
    marginLeft: "auto",
    fontStyle: "normal",
    opacity: "0.65",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    textAlign: "right",
    minWidth: "0",
  },
  ".cm-tooltip.cm-completionInfo": {
    padding: "0.375rem 0.5rem",
    maxWidth: "22rem",
    fontFamily: "var(--theme-font-family-base)",
    fontSize: "0.6875rem",
    lineHeight: "1.4",
    whiteSpace: "pre-line",
  },
};

const lightOnly = {
  ".cm-tooltip": {
    backgroundColor: surface(50),
    color: surface(900),
    border: `1px solid ${surface(300)}`,
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: primary(500, 0.2),
    color: surface(900),
  },
};

const darkOnly = {
  ".cm-tooltip": {
    backgroundColor: surface(800),
    color: surface(50),
    border: `1px solid ${surface(600)}`,
  },
  ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: primary(500, 0.28),
    color: surface(50),
  },
};

const withMode = (only) => {
  const spec = { ...common };
  for (const [selector, style] of Object.entries(only)) spec[selector] = { ...spec[selector], ...style };
  return spec;
};

const themes = {
  light: Prec.high(EditorView.theme(withMode(lightOnly))),
  dark: Prec.high(EditorView.theme(withMode(darkOnly), { dark: true })),
};

/** CodeMirror autocomplete popup theme matching Marasi App's light/dark mode. */
export const autocompleteTheme = (light) => (light ? themes.light : themes.dark);
