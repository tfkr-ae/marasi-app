// What `window.marasi` is made of, a part for each of the bridge's
// (../../parts/index.js). A part is `(link, win) => methods`, and gets the
// link to the app (link.js) and the interface's window.
import { own } from "./own.js";
import { page } from "./page.js";
import { project } from "./project.js";

export const PARTS = [
  // The extension's own routes, events and log.
  own,

  // The project's data.
  project,

  // Stores.

  // The app's look.

  // The app's page: toasts, navigation, files and links.
  page,

  // The researcher's shortcuts.
];
