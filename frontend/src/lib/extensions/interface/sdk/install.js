// The interface's side: `window.marasi`. frontend/interfaceScripts.js bundles
// it, and the app puts it before the extension's own HTML.
import { reportErrors } from "./errors.js";
import { createLink } from "./link.js";
import { PARTS } from "./parts/index.js";

/** The parts' methods in one frozen object. Two parts can each add to one namespace, such as `ui`. */
function joined(parts) {
  const all = {};
  for (const part of parts) {
    for (const [name, value] of Object.entries(part)) all[name] = typeof value === "object" ? { ...all[name], ...value } : value;
  }
  for (const value of Object.values(all)) Object.freeze(value);
  return Object.freeze(all);
}

/** `key` is the one the frame around this one has too (relay.js). */
export function install(win, key) {
  const link = createLink(win);
  reportErrors(link, win);
  // The frame around this one can't see it lose a page that hadn't loaded yet.
  win.addEventListener("pagehide", () => win.parent.postMessage({ marasi: "left", key }, "*"));
  win.marasi = joined(PARTS.map((part) => part(link, win)));
}
