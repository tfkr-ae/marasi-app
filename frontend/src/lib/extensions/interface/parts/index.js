// Everything the bridge answers an interface with. This list is the
// interface's whole reach (docs/agents/maps/extensions.md, "The bridge").
// A part is a file here, `{operations, sources, start}`, each optional:
//
// - operations: `{name: {permission, run(mount, ...args)}}`. `run` returns the
//   answer, or throws `refuse(code, message)`. With `whileClosing` it also
//   takes what was on its way as the bridge closed, whose answer goes nowhere:
//   only for something that must not be lost and needs no permission.
// - sources: `{name: {permission, listen(mount, name, send)}}`, what an
//   interface can listen to. `listen` calls `send(data)` for each `name` and
//   returns what stops it.
// - start(mount): runs once the SDK is ready, before its `ready()` resolves,
//   and may return what stops it, which gets a promise of when the last of
//   what was on its way has come. For what the app sends unasked, with
//   `mount.push`.
//
// `permission` is what the extension must have been granted, or null for none.
// The interface's code is not trusted: a part checks every argument.
import { back } from "./back.js";
import { documents } from "./documents.js";
import { info } from "./info.js";
import { launchpad } from "./launchpad.js";
import { logbook } from "./logbook.js";
import { look } from "./look.js";
import { own } from "./own.js";
import { page } from "./page.js";
import { scope } from "./scope.js";
import { settings } from "./settings.js";
import { shortcuts } from "./shortcuts.js";
import { stores } from "./stores.js";
import { streams } from "./streams.js";
import { touch } from "./touch.js";
import { traffic } from "./traffic.js";
import { waypoints } from "./waypoints.js";
import { websocket } from "./websocket.js";

export const PARTS = [
  // The extension's own routes, events and log.
  own,
  info,

  // The project's data.
  documents,
  settings,
  traffic,
  websocket,
  streams,
  logbook,
  launchpad,
  scope,
  waypoints,

  // Stores.
  stores,

  // The app's look.
  look,

  // The app's page: toasts, navigation, files, confirmations, prettify and links.
  page,
  back,

  // The researcher's shortcuts.
  shortcuts,

  // The app's gestures, on a phone.
  touch,
];
