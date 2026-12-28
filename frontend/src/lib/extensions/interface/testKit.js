// For the interface's tests: the real SDK in a stand-in window, over a real
// MessageChannel, to the real bridge and extensions store, which reach a fake
// Marasi. Each part has its own test file here, and passes the routes and the
// `app` it needs.
import { readable, writable } from "svelte/store";
import { createExtensionsApi } from "../../../stores/extensionsApi.js";
import { createExtensionsStore } from "../../../stores/createExtensionsStore.js";
import { createInterfaceStores } from "../../../stores/createInterfaceStores.js";
import { fakeServiceClient } from "../../../stores/fakeServiceClient.js";
import { openBridge } from "./bridge.js";
import { install } from "./sdk/install.js";

/** What the interface's document came with, unless a test says. */
const THEME = { mode: "light", text_scale: 1, highlights: {}, compact: false };

const NO_TOUCH = { mobile: readable(false), openMenu: () => {} };
const NO_SHORTCUTS = { keys: readable({ anywhere: [], outside_fields: [] }), press: () => false };

/** The extension the kit opens. */
export const ID = "archive";

/** A window for the SDK: `parent` hears what it is sent, in `said`. */
function sdkWindow() {
  const win = new EventTarget();
  const said = [];
  win.parent = { postMessage: (message) => said.push(message) };
  win.console = { error: () => {}, warn: () => {} };
  const look = { textContent: "" };
  win.document = Object.assign(new EventTarget(), { documentElement: { dataset: {} }, querySelector: (selector) => (selector === "style[data-m-look]" ? look : null), look });
  return { win, said };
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
 * - `stores`: what keeps the persisted stores. `reopen()`: closes the interface and opens it again, giving the new `marasi`.
 * - `logged`: the lines the interface logged. `closed()`: whether the bridge closed by itself.
 */
export async function openInterface({ permissions = [], routes = {}, app = {}, theme = THEME, isShown, isFocused, wasUsed, handOver = true } = {}) {
  const status = { project: "/p/one.marasi", project_token: "run.1" };
  const summary = { id: ID, name: "Archive", package_id: "tfkr/archive", status: "enabled", enabled: true, digest: "d1", extension_token: "ext.1", permissions };
  const listed = [summary];
  const client = fakeServiceClient({ "GET /service/status": () => ({ ...status }), "GET /extensions": () => ({ items: listed.map((e) => ({ ...e })) }), ...routes });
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
  let closes = 0;
  function start() {
    const { win, said } = sdkWindow();
    install(win, { theme });
    const { port1, port2 } = new MessageChannel();
    const bridge = openBridge(port1, {
      extension: { id: ID, digest: summary.digest },
      app: { extensions, api, service, stores, log: (id, line) => logged.push({ id, ...line }), theme: readable(theme), shortcuts: NO_SHORTCUTS, touch: NO_TOUCH, ...app },
      isShown,
      wasUsed,
      isFocused,
      onClose: () => closes++,
    });
    return { win, said, port2, bridge };
  }
  let now = start();
  const { win, said, port2 } = now;
  const hand = () => now.win.dispatchEvent(messageFrom(now.win.parent, { marasi: "port" }, [now.port2]));
  const close = () => {
    now.bridge.close();
    now.port2.close();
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
    port: port2,
    closed: () => closes,
    close,
    reopen() {
      close();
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
