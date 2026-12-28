// What every interface can do: say it is ready, call its extension's own
// routes, hear its extension's own events, and write to its log.
import { filled } from "../arguments.js";
import { refuse } from "../refusal.js";

/** As much of a line as Marasi keeps of an extension's log. */
const MAX_LINE = 8192;
const LEVELS = new Set(["info", "warn", "error"]);

/** A route's name. `.` and `..` stay as they are in an address, where they lead to another route of the control API. */
function routeName(value) {
  if (filled(value, "route") === "." || value === "..") throw refuse("invalid_argument", `There is no route ${value}`);
  return value;
}

export const own = {
  operations: {
    ready: { permission: null, run: (mount) => mount.start() },
    call: {
      permission: null,
      run: (mount, route, input) => {
        routeName(route);
        return mount.call("calling an Extension route", (link, tokens) => mount.app.api.callRoute(link, tokens, mount.id, route, input ?? {}));
      },
    },
    listen: { permission: null, run: (mount, source, name) => mount.listen(filled(source, "source"), filled(name, "event")) },
    unlisten: { permission: null, run: (mount, source, name) => mount.unlisten(source, name) },
    log: {
      permission: null,
      run: (mount, message, level) => mount.app.log(mount.id, { level: LEVELS.has(level) ? level : "info", text: String(message).slice(0, MAX_LINE) }),
    },
  },
  sources: {
    // The extension's own events only, so none passes for one of Marasi's.
    event: {
      permission: null,
      listen: (mount, name, send) => mount.app.service.on("extension.event", ({ id, event, payload }) => id === mount.id && event === name && send(payload)),
    },
    // Events were missed: Marasi dropped some for this app, or the stream was
    // down. Then a restarted service may have new tokens, which are read
    // first, so a call made on hearing this goes through.
    resync: {
      permission: null,
      listen(mount, _name, send) {
        const reopened = () =>
          mount.app.extensions
            .reload()
            .catch(() => {})
            .then(() => send(null));
        const stops = [mount.app.service.on("extension.resync", () => send(null)), mount.app.service.on("stream.open", reopened)];
        return () => stops.forEach((stop) => stop());
      },
    },
  },
};
