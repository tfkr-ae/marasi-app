// The interface's end of its port (see bridge.js). What is sent before the
// port comes waits for it.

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
          port.postMessage({ id, op, args });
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
