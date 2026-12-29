// The extension's own routes, events and log.

export const own = (link) => ({
  /** Resolves once the app answers. Calls made before that wait by themselves. */
  ready: () => link.ready,
  /** Calls the extension's own route. */
  call: (route, input) => link.request("call", route, input),
  /** Runs `callback` with the payload of each of the extension's own `event`s. */
  on: (event, callback) => link.listen("event", event, callback),
  /** Runs `callback` when events may have been missed. */
  on_resync: (callback) => link.listen("resync", "resync", () => callback()),
  /** Writes to the extension's log. `level` is "info" (the default), "warn" or "error". */
  log: (message, level) => link.request("log", message, level),
});
