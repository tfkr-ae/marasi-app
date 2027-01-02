// The interface's end of its port (see bridge.js). What is sent before the
// port comes waits for it.

const MAX_UNWRAP_DEPTH = 500;

/**
 * Materializes plain objects and arrays (such as Svelte 5 `$state` proxies)
 * into fresh plain objects/arrays so `MessagePort.postMessage` can clone them.
 * Primitives, `ArrayBuffer`s, typed arrays, functions, and non-plain objects
 * stay untouched so unsendable values still fail structured clone or bridge
 * validation as before.
 */
export function unwrapForClone(value, seen = new Map(), depth = 0) {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return seen.get(value);
  if (depth > MAX_UNWRAP_DEPTH) return value;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value;
  if (Array.isArray(value)) {
    const out = [];
    seen.set(value, out);
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (key === "length") continue;
      Object.defineProperty(out, key, {
        value: unwrapForClone(value[key], seen, depth + 1),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    const len = value.length;
    if (Number.isInteger(len) && len > out.length && len <= 0xffffffff) out.length = len;
    return out;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  const out = proto === null ? Object.create(null) : {};
  seen.set(value, out);
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    Object.defineProperty(out, key, {
      value: unwrapForClone(value[key], seen, depth + 1),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

/** `win` is the interface's window. */
export function createLink(win) {
  let port = null;
  let waiting = [];
  let calls = 0;
  const answers = new Map();
  // By source and name: the callbacks.
  const callbacks = new Map();
  const keyOf = (source, name) => `${source}\n${name}`;

  function receive({ id, result, error, push, name, data, ping }) {
    // Whether this page still answers (host.js).
    if (ping) return port.postMessage({ pong: ping });
    if (push !== undefined) {
      for (const callback of [...(callbacks.get(keyOf(push, name)) ?? [])]) {
        try {
          callback(data);
        } catch (err) {
          // One callback's error stops no other, and still reaches the log.
          queueMicrotask(() => {
            throw err;
          });
        }
      }
      return;
    }
    const answer = answers.get(id);
    answers.delete(id);
    if (error) answer?.reject(Object.assign(new Error(error.message), { code: error.code }));
    else answer?.resolve(result);
  }

  function request(op, ...args) {
    return new Promise((resolve, reject) => {
      const id = ++calls;
      const send = () => {
        try {
          try {
            port.postMessage({ id, op, args });
          } catch (err) {
            if (err?.name !== "DataCloneError") throw err;
            port.postMessage({ id, op, args: unwrapForClone(args) });
          }
          answers.set(id, { resolve, reject });
        } catch (err) {
          // A value that can't be sent, such as a function.
          reject(err);
        }
      };
      if (port) send();
      else waiting.push(send);
    });
  }

  // `ready` goes first, so whatever the app sends unasked is on its way.
  const ready = request("ready").then(() => {});

  // Only the frame around this one hands over the port, and only once. Any
  // other frame of the app's page could send a message too.
  function onMessage(event) {
    if (event.source !== win.parent || event.data?.marasi !== "port" || !event.ports[0]) return;
    win.removeEventListener("message", onMessage);
    event.stopImmediatePropagation();
    port = event.ports[0];
    port.onmessage = ({ data }) => receive(data);
    for (const send of waiting) send();
    waiting = [];
  }
  win.addEventListener("message", onMessage);

  return {
    ready,
    /** Says that nothing more comes, as the page goes. */
    end: () => port?.postMessage({ end: true }),
    /** Calls the app's operation `op`. */
    request,
    /** Runs `callback` with what the app sends of `source` by itself, asking for nothing. Returns what stops it. */
    onPush(source, name, callback) {
      const key = keyOf(source, name);
      if (!callbacks.has(key)) callbacks.set(key, new Set());
      // A function of its own, so the same callback can be given twice.
      const entry = (data) => callback(data);
      callbacks.get(key).add(entry);
      return () => callbacks.get(key).delete(entry);
    },
    /** Listens to `name` of `source`, for as long as anything here does. Returns what stops it. */
    listen(source, name, callback) {
      if (typeof callback !== "function") throw new TypeError("The callback must be a function");
      const stop = this.onPush(source, name, callback);
      const count = () => callbacks.get(keyOf(source, name)).size;
      const tell = (op) => request(op, source, name).catch((err) => win.console.error(err));
      if (count() === 1) tell("listen");
      let listening = true;
      return () => {
        if (!listening) return;
        listening = false;
        stop();
        if (!count()) tell("unlisten");
      };
    },
  };
}
