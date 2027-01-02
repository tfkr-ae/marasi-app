// The app's look as an interface gets it: `marasi.ui.theme`, and the CSS that
// follows it. Both the app (documents.js, for the first paint) and the SDK
// (sdk/parts/look.js, for each change) use it.

const WRAP_MODES = new Set(["auto", "enabled", "disabled"]);

/** Default editor preferences when the app config has not loaded yet. */
export const DEFAULT_EDITOR_PREFS = Object.freeze({
  wrap_mode: "auto",
  prettify_request: true,
  prettify_response: true,
  wrap_request: true,
  wrap_response: true,
});

/** Normalizes editor preferences into the frozen SDK shape. */
export const editorPrefsOf = (prefs = {}) => ({
  wrap_mode: WRAP_MODES.has(prefs?.wrap_mode) ? prefs.wrap_mode : "auto",
  prettify_request: prefs?.prettify_request ?? true,
  prettify_response: prefs?.prettify_response ?? true,
  wrap_request: prefs?.wrap_request ?? true,
  wrap_response: prefs?.wrap_response ?? true,
});

/**
 * `marasi.ui.theme`. `light` is the app's mode, `scale` its text size with the
 * phone's own, `palette` the effective highlights (lib/ledger/highlights.js),
 * `compact` whether the app has its phone layout, `mobile` whether the app is
 * running on iOS/Android (mirrors `html.mobile`, true even at tablet widths),
 * and `editorPrefs` the shared wrap/prettify preferences. The highlights'
 * labels are the project's data, so they stay out.
 */
export const themeOf = ({ light, scale, palette, compact, mobile = false, editorPrefs }) => ({
  mode: light ? "light" : "dark",
  text_scale: scale,
  highlights: Object.fromEntries(palette.map(({ number, color }) => [number, color])),
  compact: Boolean(compact),
  mobile: Boolean(mobile),
  editor_prefs: editorPrefsOf(editorPrefs),
});

/** The variables that change while the interface is open. Light or dark is `data-m-theme` on its `<html>`. */
export const lookCss = ({ text_scale, highlights }) =>
  `:root{--m-scale:${text_scale};${Object.entries(highlights)
    .map(([number, color]) => `--m-highlight-${number}:${color};`)
    .join("")}}`;
