// The researcher's shortcuts with focus inside an interface: the real SDK,
// bridge and dispatcher.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatalog } from "../../keybindings/catalog.js";
import { createDispatcher } from "../../keybindings/dispatcher.js";
import { interfaceShortcuts } from "../../keybindings/interfaceShortcuts.js";
import { MACOS, WINDOWS_LINUX } from "../../keybindings/platform.js";
import { element, openInterface, refusalOf } from "./testKit.js";

const FIELD = element("input");
const PAGE = element("body");

/** An interface open on `platform`, with `ran`, the actions that ran. `press` gives whether the interface's own code got the key. */
async function open(t, { platform = MACOS, isShown, isFocused, wasUsed = async () => true } = {}) {
  const dispatcher = createDispatcher({ catalog: buildCatalog(), platform });
  const ran = [];
  for (const { id } of dispatcher.catalog.actions) dispatcher.register(id, () => ran.push(id));
  const state = { route: "/extension/archive", modal: null, dialogOpen: false };
  const kit = await openInterface({ app: { shortcuts: interfaceShortcuts(dispatcher, () => state) }, isShown, isFocused, wasUsed });
  t.after(kit.close);
  await kit.marasi.ready();
  let got = false;
  // The presses have a port of their own, and the app asks before it runs one.
  const settled = async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  kit.win.addEventListener("keydown", () => (got = true), true);
  /** Presses a key. `more` is what else the browser says of it, `trusted` whether it is a real press. */
  async function press(binding, target = PAGE, { trusted = true, ...more } = {}) {
    const parts = binding.split("+");
    const key = parts.pop();
    got = false;
    const event = kit.win.keydown({ key, metaKey: parts.includes("meta"), ctrlKey: parts.includes("ctrl"), altKey: parts.includes("alt"), shiftKey: parts.includes("shift"), ...more }, target, trusted);
    assert.equal(event.defaultPrevented, !got);
    await settled();
    return got;
  }
  // The change has reached the interface once it is answered.
  async function configure(change) {
    dispatcher.configure(change);
    await kit.marasi.log("in order");
  }
  return { kit, configure, ran, press, settled };
}

test("global and interface actions run before the interface sees the key, and page actions stay out", async (t) => {
  const { ran, press } = await open(t);
  assert.equal(await press("meta+k"), false);
  assert.equal(await press("meta+r"), false);
  assert.equal(await press("meta+e"), false);
  assert.deepEqual(ran, ["global.open-menu", "interface.reload", "interface.manage"]);
  // The Ledger's Filter, and a key nothing has.
  assert.equal(await press("meta+f"), true);
  assert.equal(await press("x"), true);
  assert.equal(ran.length, 3);
});

test("a changed binding, profile or rail order applies at once", async (t) => {
  const { configure, ran, press } = await open(t);
  await configure({ overrides: { [MACOS]: { "global.go-home": ["meta+j"] } } });
  assert.equal(await press("meta+1"), true);
  assert.equal(await press("meta+j"), false);
  await configure({ overrides: {} });
  assert.equal(await press("meta+j"), true);
  await press("meta+2");
  await configure({ catalog: buildCatalog({ railOrder: ["logbook", "ledger"] }) });
  await press("meta+2");
  assert.deepEqual(ran, ["global.go-home", "global.go-ledger", "global.go-logbook"]);
});

test("a focused field keeps the keys that type and edit, and no others", async (t) => {
  const { configure, ran, press } = await open(t);
  await configure({ overrides: { [MACOS]: { "global.go-home": ["g", "meta+c", "meta+shift+z", "alt+arrowleft", "ctrl+k"] } } });
  for (const key of ["g", "meta+c", "meta+shift+z", "alt+arrowleft", "ctrl+k"]) {
    assert.equal(await press(key, FIELD), true, key);
    assert.equal(await press(key, element("p", true)), true, key);
  }
  assert.deepEqual(ran, []);
  assert.equal(await press("meta+k", FIELD), false);
  assert.equal(await press("g"), false);
  assert.equal(await press("meta+c"), false);
  assert.deepEqual(ran, ["global.open-menu", "global.go-home", "global.go-home"]);
});

test("Ctrl+K opens the menu from a field on Windows and Linux", async (t) => {
  const { ran, press } = await open(t, { platform: WINDOWS_LINUX });
  assert.equal(await press("ctrl+k", FIELD), false);
  assert.deepEqual(ran, ["global.open-menu"]);
});

test("keys sent while it is hidden or without focus do nothing", async (t) => {
  let shown = false;
  let focused = true;
  const { ran, press } = await open(t, { isShown: () => shown, isFocused: () => focused });
  await press("meta+1");
  shown = true;
  focused = false;
  await press("meta+1");
  assert.deepEqual(ran, []);
  focused = true;
  await press("meta+1");
  assert.deepEqual(ran, ["global.go-home"]);
});

test("only a real press runs anything, and only its own key", async (t) => {
  const { kit, ran, press, settled } = await open(t);
  assert.equal(await press("meta+1", PAGE, { trusted: false }), true);
  // The interface's own port can't pass one on.
  assert.equal((await refusalOf(new Promise((resolve, reject) => {
    kit.port.addEventListener("message", ({ data }) => data.id === 900 && (data.error ? reject(data.error) : resolve(data.result)));
    kit.port.postMessage({ id: 900, op: "shortcut", args: ["meta+1"] });
  }))).code, "unknown_operation");
  assert.deepEqual(ran, []);
  // It can change what an event says to everyone after the SDK, not to it.
  const { prototype } = kit.win.KeyboardEvent;
  const key = Object.getOwnPropertyDescriptor(prototype, "key");
  t.after(() => Object.defineProperty(prototype, "key", key));
  Object.defineProperty(prototype, "key", { configurable: true, get: () => "2" });
  await press("meta+1");
  // Nor by what every object inherits.
  Object.defineProperty(prototype, "key", key);
  Object.defineProperty(Object.prototype, "key", { configurable: true, set() { Object.defineProperty(this, "key", { value: "2", enumerable: true }); } });
  try {
    kit.win.keydown({ key: "1", metaKey: true }, PAGE);
  } finally {
    delete Object.prototype.key;
  }
  await settled();
  assert.deepEqual(ran, ["global.go-home", "global.go-home"]);
});

// Each is put back once the test is over.
function replace(t, of, name, value) {
  const was = Object.getOwnPropertyDescriptor(of, name);
  t.after(() => Object.defineProperty(of, name, was));
  Object.defineProperty(of, name, { ...was, ...(was.get ? { get: value } : { value }) });
}

test("no key typed in a field runs anything, whatever the interface made of what says so", async (t) => {
  const { kit, configure, ran, settled } = await open(t);
  await configure({ overrides: { [MACOS]: { "global.go-home": ["g", "meta+c"] } } });
  const { KeyboardEvent, Element, HTMLElement } = kit.win;
  replace(t, KeyboardEvent.prototype, "composedPath", () => [PAGE]);
  replace(t, Element.prototype, "localName", () => "body");
  replace(t, HTMLElement.prototype, "isContentEditable", () => false);
  const { has } = Set.prototype;
  const type = () => {
    for (const field of [FIELD, element("textarea"), element("p", true)]) {
      kit.win.keydown({ key: "g" }, field);
      kit.win.keydown({ key: "c", metaKey: true }, field);
    }
  };
  type();
  Set.prototype.has = () => true;
  try {
    type();
  } finally {
    Set.prototype.has = has;
  }
  // Nor by telling the SDK of other keys: the app has the last word.
  const keys = { anywhere: ["g", "meta+c"], outside_fields: [] };
  kit.win.dispatchEvent(new Event("nothing"));
  kit.port.dispatchEvent(new MessageEvent("message", { data: { push: "shortcuts", name: "keys", data: keys } }));
  type();
  await settled();
  assert.deepEqual(ran, []);
  // The same keys outside a field are the app's.
  kit.win.keydown({ key: "g" }, PAGE);
  await settled();
  assert.deepEqual(ran, ["global.go-home"]);
});

test("a held key runs its action once, and stays the app's", async (t) => {
  const { ran, press } = await open(t);
  assert.equal(await press("meta+1"), false);
  assert.equal(await press("meta+1", PAGE, { repeat: true }), false);
  assert.deepEqual(ran, ["global.go-home"]);
});

test("the browser must say it was used, except for Escape, which none counts", async (t) => {
  let used = false;
  const { configure, ran, press } = await open(t, { wasUsed: async () => used });
  await configure({ overrides: { [MACOS]: { "global.go-ledger": ["meta+escape"] } } });
  await press("meta+1");
  assert.deepEqual(ran, []);
  await press("meta+Escape");
  used = true;
  await press("meta+1");
  assert.deepEqual(ran, ["global.go-ledger", "global.go-home"]);
});

test("no press counts once the extension is off", async (t) => {
  const { kit, ran, press } = await open(t);
  kit.summary.status = "disabled";
  await kit.extensions.reload();
  await press("meta+1");
  assert.deepEqual([kit.closed(), ran], [1, []]);
});
