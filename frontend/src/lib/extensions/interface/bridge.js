// The app's end of one interface's port. It answers the interface from the
// fixed list in parts/, checks each entry's permission, and adds the Project
// token and Extension token, which the interface never sees. It closes for
// good once the extension it was opened for isn't running at that version any
// more, or the app has left its project or connection.
//
// Over the port, the interface sends `{id, op, args}` and gets
// `{id, result}` or `{id, error: {code, message}}`. The app sends
// `{push: source, name, data}` by itself.
//
// A closed bridge answers nothing, and still takes what `whileClosing`
// operations the interface sent before it went: they may be on their way. The
// SDK's `{end: true}`, its page's last word, says that all have arrived. One
// that hangs never says it, so that is waited for only so long.
import { get } from "svelte/store";
import { PARTS } from "./parts/index.js";
import { refuse, toAnswer } from "./refusal.js";

/** How long a closed bridge waits for what is still on its way. */
const CLOSING_MS = 1000;

/** The parts' `operations` or `sources` in one Map. An entry must say its permission, and no two share a name. */
function listOf(parts, key) {
  const list = new Map();
  for (const part of parts) {
    for (const [name, entry] of Object.entries(part[key] ?? {})) {
      if (entry.permission === undefined) throw new Error(`${name} names no permission`);
      if (list.has(name)) throw new Error(`${name} is listed twice`);
      list.set(name, entry);
    }
  }
  return list;
}

/**
 * Answers the interface of `extension` (`{id, digest}`) on `port`.
 *
 * `app` is what the parts work with: `extensions` (the extensions store),
 * `api` (extensionsApi), `service` (the client, for its events),
 * `log(id, {level, text})`, and what later parts add. `isShown()` says
 * whether the interface is on screen, `isFocused()` whether it has the
 * keyboard, and `wasUsed()` resolves to whether it was clicked or had a key
 * pressed just now (host.js). `presses` is the port its real key presses come
 * on (parts/shortcuts.js). `onClose` runs once, when the bridge closes by
 * itself. Returns `close()`.
 */
export function openBridge(port, { extension: { id, digest }, app, isShown = () => true, isFocused = () => true, wasUsed = async () => false, presses, onClose = () => {} }, parts = PARTS) {
  const operations = listOf(parts, "operations");
  const sources = listOf(parts, "sources");
  const place = app.extensions.place();
  // By source and name: what stops each thing the interface listens to.
  const heard = new Map();
  const stops = [];
  let started = false;
  let closed = false;
  // Ends the wait for what is on its way, once it has closed.
  let arrived = null;
  // Whether the service has another project open than the one shown. The app
  // may stay on its own for a while, such as to ask about unsaved work.
  let away = false;

  const send = (message) => {
    if (!closed) port.postMessage(message);
  };
  const extension = () => get(app.extensions).installed.find((e) => e.id === id && e.digest === digest && e.status === "enabled") ?? null;

  function close() {
    if (closed) return;
    closed = true;
    const drained = new Promise((resolve) => (arrived = resolve)).then(() => {
      clearTimeout(timer);
      port.onmessage = null;
      port.close();
    });
    const timer = setTimeout(arrived, CLOSING_MS);
    for (const stop of [...heard.values(), ...stops]) stop?.(drained);
    heard.clear();
  }
  // What comes once it has closed.
  function late({ end: ended, op, args }) {
    if (ended) return arrived();
    const operation = operations.get(op);
    if (!operation?.whileClosing || !Array.isArray(args)) return;
    try {
      operation.run(mount, ...args);
    } catch {
      // Nobody is left to tell.
    }
  }
  function end() {
    if (closed) return;
    close();
    onClose();
  }

  // The extension, while it has `permission`.
  function allowed({ permission }, what) {
    const now = extension();
    if (!now) throw refuse("closed", "The interface was stopped");
    if (permission !== null && !now.permissions.includes(permission)) throw refuse("permission_denied", `${what} needs ${permission}`);
  }

  // What the parts are given.
  const mount = {
    id,
    app,
    isShown,
    wasUsed,
    presses,
    /** The extension as Marasi lists it now, null once it isn't running at this version. */
    extension,
    isFocused,
    push: (source, name, data) => send({ push: source, name, data }),
    /** Runs `request(link, tokens)` with both tokens. `what` names it. */
    call: (what, request) => app.extensions.call(id, what, request, { at: place.bind() }),
    start() {
      if (started) return;
      started = true;
      for (const part of parts) stops.push(part.start?.(mount));
    },
    listen(source, name) {
      const from = sources.get(source);
      if (!from) throw refuse("unknown_source", `There is no ${source} to listen to`);
      allowed(from, `Listening to ${source}`);
      const key = `${source}\n${name}`;
      if (heard.has(key)) return;
      heard.set(key, null);
      try {
        heard.set(key, from.listen(mount, name, (data) => heard.has(key) && !away && mount.push(source, name, data)));
      } catch (err) {
        heard.delete(key);
        throw err;
      }
    },
    unlisten(source, name) {
      const key = `${source}\n${name}`;
      const stop = heard.get(key);
      heard.delete(key);
      stop?.();
    },
  };

  async function answer(op, args) {
    const operation = operations.get(op);
    if (!operation) throw refuse("unknown_operation", `There is no ${String(op)}`);
    allowed(operation, op);
    return (await operation.run(mount, ...(Array.isArray(args) ? args : []))) ?? null;
  }

  port.onmessage = async ({ data }) => {
    if (!closed && (!extension() || place.left())) end();
    if (closed) return late(data ?? {});
    const { id: call, op, args } = data ?? {};
    if (!Number.isSafeInteger(call)) return;
    try {
      send({ id: call, result: await answer(op, args) });
    } catch (err) {
      send({ id: call, error: toAnswer(err) });
    }
  };
  stops.push(app.service.on("project.opened", ({ project }) => (away = project !== get(app.extensions).project?.path)));
  // Turned off, removed, replaced, or another project's: `clear` empties the store.
  stops.push(app.extensions.subscribe(() => extension() || end()));
  if (closed) stops.pop()?.();
  return { close };
}
