// The interface's side: `window.marasi`. frontend/interfaceScripts.js bundles
// it, and the app puts it before the extension's own HTML.
import { reportErrors } from "./errors.js";
import { keepFocus } from "./focus.js";
import { createLink } from "./link.js";
import { PARTS } from "./parts/index.js";
import { openPresses } from "./presses.js";

// The parts' methods in one object. A namespace, such as `ui`, can be of
// several parts, and keeps its getters.
function assemble(parts) {
  const all = {};
  for (const [name, value] of parts.flatMap(Object.entries)) {
    all[name] = typeof value === "object" ? Object.defineProperties(all[name] ?? {}, Object.getOwnPropertyDescriptors(value)) : value;
  }
  for (const value of Object.values(all)) Object.freeze(value);
  return Object.freeze(all);
}

/** `given` is what the interface's document came with: `key`, the one the frame around this one has too (relay.js), and `theme`, the app's look. */
export function install(win, given) {
  const link = createLink(win);
  reportErrors(link, win);
  keepFocus(win);
  win.addEventListener("pagehide", link.end);
  // The frame around this one can't see it lose a page that hadn't loaded yet.
  win.addEventListener("pagehide", () => win.parent.postMessage({ marasi: "left", key: given.key }, "*"));
  const presses = openPresses(win);
  // Private intra-SDK wiring (never exposed on `window`): lets base SDK
  // primitives (such as `create_pager`) query opt-in editor selection state
  // without pulling `@codemirror/view` into the base bundle.
  const internal = {
    hasEditorSelection: () => false,
  };
  win.marasi = assemble(PARTS.map((part) => part(link, win, { ...given, presses, internal })));
}
