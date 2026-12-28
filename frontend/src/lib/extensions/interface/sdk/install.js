// The interface's side: `window.marasi`. frontend/interfaceScripts.js bundles
// it, and the app puts it before the extension's own HTML.
import { reportErrors } from "./errors.js";
import { createLink } from "./link.js";
import { PARTS } from "./parts/index.js";

/** `key` is the one the frame around this one has too (relay.js). */
export function install(win, key) {
  const link = createLink(win);
  reportErrors(link, win);
  // The frame around this one can't see it lose a page that hadn't loaded yet.
  win.addEventListener("pagehide", () => win.parent.postMessage({ marasi: "left", key }, "*"));
  win.marasi = Object.freeze(Object.assign({}, ...PARTS.map((part) => part(link, win))));
}
