// What `window.marasi` is made of, a part for each of the bridge's
// (../../parts/index.js). A part is `(link, win, given) => methods`, and gets
// the link to the app (link.js), the interface's window, and what its document
// came with, `{key, theme}`, with `presses` (../presses.js). Parts can share a namespace, such as `ui`.
import { back } from "./back.js";
import { dock } from "./dock.js";
import { editor } from "./editor.js";
import { icons } from "./icons.js";
import { info } from "./info.js";
import { look } from "./look.js";
import { menu } from "./menu.js";
import { own } from "./own.js";
import { page } from "./page.js";
import { pager } from "./pager.js";
import { project } from "./project.js";
import { shortcuts } from "./shortcuts.js";
import { split } from "./split.js";
import { stores } from "./stores.js";
import { touch } from "./touch.js";
import { virtualTable } from "./virtualTable.js";

export const PARTS = [
  // The extension's own routes, events and log.
  own,
  info,

  // The project's data.
  project,

  // Stores.
  stores,

  // The app's look.
  look,

  // The app's page: toasts, navigation, files, confirmations, prettify, back, icons, workbench layout, menus, virtual tables and opt-in editor.
  page,
  back,
  icons,
  split,
  dock,
  pager,
  menu,
  virtualTable,
  editor,

  // The researcher's shortcuts.
  shortcuts,

  // The app's gestures, on a phone.
  touch,
];
