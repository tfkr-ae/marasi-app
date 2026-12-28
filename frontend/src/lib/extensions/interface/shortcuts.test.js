// The researcher's shortcuts with focus inside an interface: the real SDK,
// bridge and dispatcher.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatalog } from "../../keybindings/catalog.js";
import { createDispatcher } from "../../keybindings/dispatcher.js";
import { interfaceShortcuts } from "../../keybindings/interfaceShortcuts.js";
import { MACOS, WINDOWS_LINUX } from "../../keybindings/platform.js";
import { openInterface } from "./testKit.js";

const FIELD = { tagName: "INPUT" };
const PAGE = { tagName: "BODY" };

/** An interface open on `platform`, with `ran`, the actions that ran. `press` gives whether the interface's own code got the key. */
async function open(t, { platform = MACOS, isShown, isFocused } = {}) {
  const dispatcher = createDispatcher({ catalog: buildCatalog(), platform });
  const ran = [];
  for (const { id } of dispatcher.catalog.actions) dispatcher.register(id, () => ran.push(id));
  const state = { route: "/extension/archive", modal: null, dialogOpen: false };
  const kit = await openInterface({ app: { shortcuts: interfaceShortcuts(dispatcher, () => state) }, isShown, isFocused });
  t.after(kit.close);
  await kit.marasi.ready();
  let got = false;
  kit.win.addEventListener("keydown", () => (got = true), true);
  async function press(binding, target = PAGE) {
    const parts = binding.split("+");
    const key = parts.pop();
    const event = new Event("keydown", { cancelable: true });
    Object.assign(event, { key, metaKey: parts.includes("meta"), ctrlKey: parts.includes("ctrl"), altKey: parts.includes("alt"), shiftKey: parts.includes("shift") });
    event.composedPath = () => [target];
    got = false;
    kit.win.dispatchEvent(event);
    assert.equal(event.defaultPrevented, !got);
    await kit.marasi.log("in order");
    return got;
  }
  // The change has reached the interface once it is answered.
  async function configure(change) {
    dispatcher.configure(change);
    await kit.marasi.log("in order");
  }
  return { kit, configure, ran, press };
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
    assert.equal(await press(key, { tagName: "P", isContentEditable: true }), true, key);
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

test("a faked press runs nothing but those, and is told nothing", async (t) => {
  const { kit, ran } = await open(t);
  const answers = [];
  kit.port.onmessage = ({ data }) => "id" in data && answers.push(data);
  const send = (id, ...args) => kit.port.postMessage({ id, op: "shortcut", args });
  [["meta+f"], ["global.go-home"], [{ key: "1" }], [], ["meta+1"]].forEach((args, i) => send(900 + i, ...args));
  while (answers.length < 5) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(ran, ["global.go-home"]);
  assert.ok(answers.every(({ result, error }) => result === null || error.code === "invalid_argument"));
});
