// The app's side of an interface's frame: it hands over the port once the
// interface has loaded, and closes it for good when the interface leaves its
// page.

/**
 * Hosts the interface in `frame`, the outer iframe. `open(port, {wasUsed, presses})`
 * answers it (bridge.js) and returns `{close}`. `onStop` runs once, when the
 * interface stopped by itself. Returns what closes it.
 *
 * `wasUsed()` resolves to whether the researcher clicked or pressed a key in
 * the interface in the last few seconds. The outer frame says so (relay.js),
 * whose word the interface can't fake. `presses` is the port for the keys
 * pressed in it (sdk/parts/shortcuts.js).
 */
export function hostFrame(frame, { win = window, open, onStop }) {
  let bridge = null;
  let loads = 0;
  let closed = false;
  let asked = 0;
  const asking = new Map();

  const wasUsed = () =>
    new Promise((resolve) => {
      asking.set(++asked, resolve);
      frame.contentWindow?.postMessage({ marasi: "used?", id: asked }, "*");
    });

  function close() {
    if (closed) return;
    closed = true;
    win.removeEventListener("message", onMessage);
    frame.removeEventListener("load", onLoad);
    bridge?.close();
  }
  function stop() {
    if (closed) return;
    close();
    onStop();
  }
  function onMessage({ source, data, ports }) {
    // Every frame's messages come here, so only the outer frame's count.
    if (source !== frame.contentWindow) return;
    if (data?.marasi === "left") stop();
    if (data?.marasi === "used") {
      asking.get(data.id)?.(data.used === true);
      asking.delete(data.id);
    }
    if (data?.marasi !== "loaded" || bridge) return;
    const { port1, port2 } = new MessageChannel();
    bridge = open(port1, { wasUsed, presses: ports[0] });
    frame.contentWindow.postMessage({ marasi: "port" }, "*", [port2]);
  }
  function onLoad() {
    loads += 1;
    if (loads > 1) stop();
  }
  win.addEventListener("message", onMessage);
  frame.addEventListener("load", onLoad);
  return close;
}
