// The app's look as an interface gets it: `marasi.ui.theme`, and the CSS that
// follows it. Both the app (documents.js, for the first paint) and the SDK
// (sdk/parts/look.js, for each change) use it.

/**
 * `marasi.ui.theme`. `light` is the app's mode, `scale` its text size with the
 * phone's own, `palette` the effective highlights (lib/ledger/highlights.js)
 * and `compact` whether the app has its phone layout. The highlights' labels
 * are the project's data, so they stay out.
 */
export const themeOf = ({ light, scale, palette, compact }) => ({
  mode: light ? "light" : "dark",
  text_scale: scale,
  highlights: Object.fromEntries(palette.map(({ number, color }) => [number, color])),
  compact,
});

/** The variables that change while the interface is open. Light or dark is `data-m-theme` on its `<html>`. */
export const lookCss = ({ text_scale, highlights }) =>
  `:root{--m-scale:${text_scale};${Object.entries(highlights)
    .map(([number, color]) => `--m-highlight-${number}:${color};`)
    .join("")}}`;
