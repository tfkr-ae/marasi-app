// The app's side of an interface's view: it opens one, keeps it where the
// interface's page is, hands the interface its port once it has loaded, and
// closes all of it for good when the interface leaves its page.
import { followPlace } from "./placement.js";
import { createWire } from "./wire.js";

/** How long a view that goes may take to say what must not be lost. */
const LEAVING_MS = 1000;
/** How often an interface is asked whether it answers. */
const PING_MS = 2000;
/** After how many times without an answer it counts as stuck: on screen, while it loads, and out of sight, where it is stopped for that. */
const MISSED = { shown: 4, loading: 10, hidden: 15 };

/** A stand-in for a MessagePort, over the wire. */
function portOver(send) {
  const listeners = new Set();
  let handler = null;
  return {
    port: {
      postMessage: send,
      set onmessage(next) {
        handler = next;
      },
      addEventListener: (type, listener) => type === "message" && listeners.add(listener),
      removeEventListener: (type, listener) => listeners.delete(listener),
      close() {
        handler = null;
        listeners.clear();
      },
    },
    deliver(data) {
      handler?.({ data });
      for (const listener of [...listeners]) listener({ data });
    },
  };
}

/**
 * Hosts the interface in the place of `element`, in a view from `views`
 * (views.js). `documentWith(key)` gives the view's page and `inner` the
 * interface's: `{html, id}`.
 *
 * `open(port, {wasUsed, presses, isFocused})` answers it (bridge.js) and
 * returns `{close}`. `onStop(why)` runs once, when the interface stopped by
 * itself, with why if it never opened,
 * and `onStuck(stuck)` when it stops answering, or answers again. Returns
 * `{show(shown), background(colour), close()}`.
 *
 * `wasUsed()` resolves to whether the researcher clicked or pressed a key in
 * the interface in the last few seconds. The app's page in the view says so
 * (relay.js), whose word the interface can't fake. `presses` is the port for
 * the keys pressed in it (sdk/presses.js).
 */
export function hostInterface(element, { views, documentWith, inner, open, onStop, onTerminated = null, onStuck = () => {}, onTab = () => {}, env = {} }) {
  const doc = env.doc ?? document;
  const win = env.win ?? (typeof window !== "undefined" ? window : null);
  const key = crypto.getRandomValues(new Uint32Array(4)).join("");
  const asking = new Map();
  let asked = 0;
  let bridge = null;
  let closed = false;
  let shown = false;
  let focused = false;
  let stuck = false;
  let targetEl = element;
  // Times asked since it last answered. Not the time: that goes on while the
  // computer sleeps, and neither side does.
  let missed = 0;
  const link = portOver((message) => wire.say({ link: message }));
  const presses = portOver(() => {});

  const view = views.open({
    id: key,
    element,
    page: documentWith(key),
    hear: (text) => wire.hear(text),
    fail: (why) => stop(`Interface not opened: ${why}`),
    terminated: handleTerminated,
  });
  // What is said before the view's page listens would be lost.
  let early = [];
  const wire = createWire(key, { send: (text) => (early ? early.push(text) : view.say(text)), receive });
  const place = followPlace(element, view, {
    // A menu or a dialog has the keyboard.
    onCover: () => focused && view.blur(),
    onShown: (now) => wire.say({ shown: now }),
    // Back from behind a menu or a dialog, with the focus it had.
    onUncover: () => doc.activeElement === targetEl && view.focus(),
    env,
  });

  const wasUsed = () =>
    new Promise((resolve) => {
      asking.set(++asked, resolve);
      wire.say({ used: asked });
    });

  // The page's own focus follows the view's, so that what gives it back to
  // where it was (overlayIsolation.js) gives it back here.
  let following = false;
  const onFocus = ({ target }) => target === targetEl && !following && view.focus();
  targetEl.addEventListener("focus", onFocus);
  function follow(now) {
    focused = now;
    if (!now || targetEl.contains(doc.activeElement)) return;
    following = true;
    targetEl.focus({ preventScroll: true });
    following = false;
  }

  function setStuck(now) {
    if (stuck === now) return;
    stuck = now;
    place.hide(now);
    onStuck(now);
  }
  let pinged = 0;
  function sendPing() {
    // The SDK answers, in the interface's own frame: the browser may run that
    // in another process than the page around it.
    if (bridge) link.port.postMessage({ ping: ++pinged });
  }
  const pings = setInterval(() => {
    // A browser may let both sleep while the window is out of sight.
    if (doc.hidden) {
      missed = 0;
      return;
    }
    if (missed >= (shown ? (bridge ? MISSED.shown : MISSED.loading) : MISSED.hidden)) setStuck(true);
    missed += 1;
    sendPing();
  }, PING_MS);

  // On foreground resume, re-sync native placement immediately and probe
  // liveness right away instead of waiting for delayed interval ticks.
  function onResume() {
    if (closed || doc.hidden) return;
    place.refresh();
    if (shown) {
      if (bridge) {
        missed = 1;
        sendPing();
      } else {
        missed = 0;
      }
    }
  }
  const onVisibility = () => {
    if (!doc.hidden) onResume();
  };
  doc.addEventListener?.("visibilitychange", onVisibility);
  win?.addEventListener?.("pageshow", onResume);

  let gone = null;
  function close(immediate = false) {
    if (closed) return;
    closed = true;
    clearInterval(pings);
    doc.removeEventListener?.("visibilitychange", onVisibility);
    win?.removeEventListener?.("pageshow", onResume);
    targetEl.removeEventListener("focus", onFocus);
    place.stop();
    if (focused) view.blur();
    bridge?.close();
    if (immediate) {
      // The renderer process is already gone; drain the bridge immediately so
      // persisted stores flush without waiting for a pagehide that cannot come.
      link.deliver({ end: true });
      end();
      return;
    }
    wire.say({ close: true });
    // What the interface sends as it goes ends with its link's last word.
    gone = setTimeout(end, bridge && !stuck ? LEAVING_MS : 0);
  }
  function end() {
    clearTimeout(gone);
    view.close();
  }
  function stop(why) {
    if (closed) return;
    close();
    onStop(why);
  }
  function handleTerminated() {
    if (closed) return;
    close(true);
    if (onTerminated) onTerminated();
    else onStop("Interface stopped");
  }

  function answers() {
    missed = 0;
    setStuck(false);
  }
  function receive(message) {
    if (message.up && early) {
      const waiting = early;
      early = null;
      waiting.forEach(view.say);
      wire.say({ open: inner });
    }
    if (message.loaded && !bridge && !closed) {
      bridge = open(link.port, { wasUsed, presses: presses.port, isFocused: () => focused });
      place.ready();
      answers();
    }
    if (message.link?.pong) answers();
    else if (message.link) link.deliver(message.link);
    if (message.press && !closed) presses.deliver(message.press);
    if (message.used) {
      asking.get(message.used)?.(message.yes === true);
      asking.delete(message.used);
    }
    if (closed) {
      if (message.link?.end) end();
      return;
    }
    if (typeof message.focused === "boolean") follow(message.focused);
    if (message.tab) onTab(message.tab === "before");
    if (message.left) stop();
  }

  return {
    /** Whether it is on screen. */
    show(now) {
      const changed = shown !== now;
      shown = now;
      if (changed && now) {
        missed = bridge ? Math.min(missed, 1) : 0;
        if (bridge && !doc.hidden) sendPing();
      }
      if (!now && focused) view.blur();
      place.show(now);
    },
    /** Moves this running view to track `nextElement` (or back to its page element when null) without reloading. */
    rehost(nextElement) {
      const next = nextElement || element;
      if (closed || next === targetEl) return;
      targetEl.removeEventListener("focus", onFocus);
      targetEl = next;
      targetEl.addEventListener("focus", onFocus);
      place.target(targetEl);
    },
    /** The app's own colour, for an interface that has none. */
    background: (colour) => wire.say({ background: colour }),
    close,
  };
}
