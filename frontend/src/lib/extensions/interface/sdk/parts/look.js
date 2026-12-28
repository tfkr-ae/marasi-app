// The app's look: `ui.theme` and `ui.on_theme`, and the CSS variables that
// follow it. An interface without the SDK's styles has no `data-m-look`.
import { lookCss } from "../../theme.js";

const frozen = (theme) => Object.freeze({ ...theme, highlights: Object.freeze({ ...theme.highlights }) });

export function look(link, win, { theme: given }) {
  let theme = frozen(given);
  link.onPush("theme", "theme", (next) => {
    // The app sends it again when something else changed.
    if (JSON.stringify(next) === JSON.stringify(theme)) return;
    theme = frozen(next);
    win.document.documentElement.dataset.mTheme = theme.mode;
    const style = win.document.querySelector("style[data-m-look]");
    if (style) style.textContent = lookCss(theme);
  });
  return {
    ui: {
      /** `{mode, text_scale, highlights, compact}` as it is now: "light" or "dark", 1 at the default size, colours by highlight number, and whether the app has its phone layout. */
      get theme() {
        return theme;
      },
      /** Runs `callback` with the new `ui.theme` at each change. */
      on_theme(callback) {
        if (typeof callback !== "function") throw new TypeError("The callback must be a function");
        let seen = theme;
        return link.onPush("theme", "theme", () => {
          if (theme !== seen) callback((seen = theme));
        });
      },
    },
  };
}
