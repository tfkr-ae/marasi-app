// For the interface's tests: the real SDK in a stand-in window, over a real
// MessageChannel, to the real bridge and extensions store, which reach a fake
// Marasi. Each part has its own test file here, and passes the routes and the
// `app` it needs.
import { readable, writable } from "svelte/store";
import { createExtensionsApi } from "../../../stores/extensionsApi.js";
import { createExtensionsStore } from "../../../stores/createExtensionsStore.js";
import { createInterfaceBadges } from "../../../stores/createInterfaceBadges.js";
import { createInterfaceCommands } from "../../../stores/createInterfaceCommands.js";
import { createInterfaceFocus } from "../../../stores/createInterfaceFocus.js";
import { createInterfaceStores } from "../../../stores/createInterfaceStores.js";
import { fakeServiceClient } from "../../../stores/fakeServiceClient.js";
import { effectivePalette } from "../../ledger/highlights.js";
import { openBridge } from "./bridge.js";
import { install } from "./sdk/install.js";

/** What the interface's document came with, unless a test says. */
const THEME = {
  mode: "light",
  text_scale: 1,
  highlights: {},
  compact: false,
  mobile: false,
  editor_prefs: {
    wrap_mode: "auto",
    prettify_request: true,
    prettify_response: true,
    wrap_request: true,
    wrap_response: true,
  },
};

const NO_TOUCH = { mobile: readable(false), openMenu: () => {} };
const NO_SHORTCUTS = { keys: readable({ anywhere: [], outside_fields: [] }), press: () => false };
const NO_BACK = { register: () => () => {} };

/** The extension the kit opens. */
export const ID = "archive";

/** What is focused, as a browser has it: what it is can be read only with its class's own getters. */
class Element {
  #name;
  constructor(name) {
    this.#name = name;
  }
  get localName() {
    return this.#name;
  }
  closest() {
    return null;
  }
}
class HTMLElement extends Element {
  #editable;
  constructor(name, editable = false) {
    super(name);
    this.#editable = editable;
  }
  get isContentEditable() {
    return this.#editable;
  }
}
export const element = (name, editable) => new HTMLElement(name, editable);

/** A keydown as a browser gives it. Node lets no event be trusted, so this is a class of its own. */
class KeyboardEvent {
  #fields;
  #target;
  defaultPrevented = false;
  stopped = false;
  constructor(fields, target, trusted) {
    this.#fields = fields;
    this.#target = target;
    Object.defineProperty(this, "isTrusted", { get: () => trusted });
  }
  composedPath() {
    return [this.#target];
  }
  getModifierState(key) {
    return key === "AltGraph" && Boolean(this.#fields.altGraph);
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopImmediatePropagation() {
    this.stopped = true;
  }
  static {
    const none = { key: "", code: "", keyCode: 0, isComposing: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false };
    for (const [name, value] of Object.entries(none)) Object.defineProperty(this.prototype, name, { configurable: true, get() { return this.#fields[name] ?? value; } });
  }
}

/** The window for the SDK's keys and touches: `keydown(fields, target, trusted)` gives the event once its listeners had it. */
class KeyWindow extends EventTarget {
  #keydowns = [];
  KeyboardEvent = KeyboardEvent;
  Event = KeyboardEvent;
  Element = Element;
  HTMLElement = HTMLElement;
  #touches = new Map();
  addEventListener(type, listener, options) {
    if (type === "keydown") this.#keydowns.push(listener);
    else if (type.startsWith("touch")) this.#touches.set(listener, type);
    else super.addEventListener(type, listener, options);
  }
  removeEventListener(type, listener, options) {
    if (!this.#touches.delete(listener)) super.removeEventListener(type, listener, options);
  }
  /** Fingers at each height of `ys`: "touchstart", "touchmove" or "touchend". Gives whether the page was kept from scrolling. */
  touch(type, ys, trusted = true) {
    let kept = false;
    const event = { type, isTrusted: trusted, cancelable: true, touches: ys.map((clientY, i) => ({ clientX: 100 + 60 * i, clientY })), preventDefault: () => (kept = true) };
    for (const [listener, of] of [...this.#touches]) if (of === type) listener(event);
    return kept;
  }
  keydown(fields, target, trusted = true) {
    const event = new KeyboardEvent(fields, target, trusted);
    for (const listener of this.#keydowns) if (!event.stopped) listener(event);
    return event;
  }
}

/** A window for the SDK: `parent` hears what it is sent, in `said`, and the port for the keys pressed, in `presses()`. */
function sdkWindow() {
  const win = new KeyWindow();
  const said = [];
  let presses;
  win.parent = {
    postMessage(message, target, ports = []) {
      if (message.marasi === "presses") presses ??= ports[0];
      else said.push(message);
    },
  };
  win.console = { error: () => {}, warn: () => {} };
  const look = { textContent: "" };
  win.document = Object.assign(new EventTarget(), { documentElement: { dataset: {} }, querySelector: (selector) => (selector === "style[data-m-look]" ? look : null), look });
  return { win, said, presses: () => presses };
}

/** A `message` event as a window gets it. */
export const messageFrom = (source, data, ports = []) => Object.assign(new Event("message"), { source, data, ports });

/**
 * Opens an interface with `permissions`. `routes` are the fake Marasi's, and
 * `app` what the parts under test work with. `theme` is the look its document
 * came with. Close it with `t.after(kit.close)`.
 *
 * - `marasi`: the SDK, as the interface has it. `win` is its window.
 * - `service.emit(name, data)`: an event of Marasi's.
 * - `extensions`, `client`: the store and the fake Marasi, with its `calls`.
 * - `instance`: which Marasi the app reaches.
 * - `summary`: the extension as Marasi lists it. Change it, then `extensions.reload()`.
 * - `stores`: what keeps the persisted stores. `reopen()`: closes the interface and opens it again, giving the new `marasi`. With `{hangs: true}` the old one never says that it went.
 * - `logged`: the lines the interface logged. `closed()`: whether the bridge closed by itself.
 */
export async function openInterface({ permissions = [], routes = {}, app = {}, theme = THEME, info, isShown, isFocused, wasUsed, handOver = true } = {}) {
  const status = { project: "/p/one.marasi", project_token: "run.1" };
  const summary = { id: ID, name: "Archive", package_id: "tfkr/archive", version: "1.0.0", development: false, status: "enabled", enabled: true, digest: "d1", rig_token: "ext.1", permissions };
  const listed = [summary];
  const client = fakeServiceClient({ "GET /service/status": () => ({ ...status }), "GET /rigs": () => ({ items: listed.map((e) => ({ ...e })) }), ...routes });
  const instance = writable({ where: "local", returning: false });
  const api = createExtensionsApi(client, instance);
  const extensions = createExtensionsStore(api);
  await extensions.load();

  const handlers = new Map();
  const service = {
    on(name, handler) {
      handlers.set(name, (handlers.get(name) ?? new Set()).add(handler));
      return () => handlers.get(name).delete(handler);
    },
    emit: (name, data) => handlers.get(name)?.forEach((handler) => handler(data)),
    listeners: (name) => handlers.get(name)?.size ?? 0,
  };
  const logged = [];
  const stores = createInterfaceStores();
  const focus = createInterfaceFocus();
  const badges = createInterfaceBadges();
  const commands = createInterfaceCommands();
  const highlights = writable(effectivePalette());
  let closes = 0;
  function start() {
    const { win, said, presses } = sdkWindow();
    install(win, { theme, info });
    const { port1, port2 } = new MessageChannel();
    const bridge = openBridge(port1, {
      extension: { id: ID, digest: summary.digest },
      app: { extensions, api, service, stores, focus, badges, commands, highlights, apiLevel: () => 1, log: (id, line) => logged.push({ id, ...line }), theme: readable(theme), shortcuts: NO_SHORTCUTS, touch: NO_TOUCH, back: NO_BACK, ...app },
      isShown,
      wasUsed,
      isFocused,
      presses: presses(),
      onClose: () => closes++,
    });
    return { win, said, port2, bridge };
  }
  let now = start();
  const { win, said, port2 } = now;
  const hand = () => now.win.dispatchEvent(messageFrom(now.win.parent, { marasi: "port" }, [now.port2]));
  // As the page does: the bridge first, then the frame, which says so on its port as it goes.
  const close = ({ hangs = false } = {}) => {
    now.bridge.close();
    if (!hangs) {
      now.win.dispatchEvent(new Event("pagehide"));
      now.port2.close();
    }
  };
  if (handOver) hand();
  return {
    marasi: win.marasi,
    win,
    said,
    hand,
    client,
    instance,
    extensions,
    service,
    status,
    summary,
    listed,
    logged,
    stores,
    focus,
    badges,
    commands,
    highlights,
    port: port2,
    closed: () => closes,
    close,
    reopen(how) {
      close(how);
      now = start();
      hand();
      return now.win.marasi;
    },
  };
}

/** What a promise was refused with, `{code, message}`. */
export const refusalOf = (promise) =>
  promise.then(
    (value) => {
      throw new Error(`It answered ${JSON.stringify(value)}`);
    },
    ({ code, message }) => ({ code, message }),
  );
