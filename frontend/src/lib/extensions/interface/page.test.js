// An interface and the app's page: toasts, navigation, copying, saving and
// links (parts/page.js), over the real SDK, port and bridge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { messageBody } from "../../httpHighlight.js";
import { canPrettify, prettify as formatBody } from "../../prettify/formatters.js";
import { timed } from "../../testTime.js";
import { fileNameOf, webAddress } from "./address.js";
import { editor } from "./sdk/parts/editor.js";
import { openInterface, refusalOf } from "./testKit.js";

async function fakePrettify(text, { from = 0, format, signal } = {}) {
  signal?.throwIfAborted();
  const body = format === undefined ? messageBody(text) : { from, format };
  if (!canPrettify(body.format)) return text;
  const changed = formatBody(text.slice(body.from), body.format);
  return text.slice(0, body.from) + changed;
}

const settled = () => new Promise((resolve) => setImmediate(resolve));
const PAIR = { type: "pair", id: "0190b5c0-0000-7000-8000-000000000001" };

// The app's page: what it was asked to do, in `did`.
async function openOnPage({ used = true, shown = true, chefShown = true, follow, ...options } = {}) {
  const did = [];
  const chef = writable(chefShown);
  const queue = (what) => {
    const { subscribe, update } = writable([]);
    let ids = 0;
    return {
      subscribe,
      update,
      trigger(item) {
        const id = item.id ?? `${++ids}`;
        update((items) => [...items, Object.assign(item, { id })]);
        did.push([what, item]);
        return id;
      },
      close(id) {
        const closing = id === undefined ? get({ subscribe })[0] : get({ subscribe }).find((item) => item.id === id);
        update((items) => (id === undefined ? items.slice(1) : items.filter((item) => item.id !== id)));
        closing?.callback?.({ id: closing?.id, status: "closed" });
      },
    };
  };
  const page = {
    toastStore: queue("toast"),
    modalStore: queue("modal"),
    followerFor: (toasts, modals) => async (open, still, opts) => (follow ? follow(open, still, toasts, modals, opts) : still() && Boolean(did.push(["open", open, opts]))),
    copyText: async (text) => void did.push(["copy", text]),
    saveFile: async (...args) => (did.push(["save", ...args]), "/home/r/a.txt"),
    openFile: async (...args) => (did.push(["open_file", ...args]), { name: "rules.json", content_base64: Buffer.from('{"ok":true}').toString("base64") }),
    openLink: async (address) => void did.push(["link", address]),
    prettify: fakePrettify,
    chefShown: chef,
    sendToCyberChef: async (text, _toasts, opts) => void did.push(["cyberchef", text, opts]),
  };
  const now = { used, shown, chef };
  const kit = await openInterface({ app: { page }, isShown: () => now.shown, wasUsed: async () => now.used, ...options });
  await kit.marasi.ready();
  return { ...kit, did, page, now, toasts: () => get(page.toastStore).map(({ message }) => message) };
}

// A click as the interface's window gets it, on `<a href>`. Resolves to
// whether the browser would still follow it, once the app has had its say.
async function click(kit, href, { type = "click", button = 0, handled = false } = {}) {
  const anchor = { localName: "a", hasAttribute: (name) => name === "href", getAttribute: (name) => (name === "href" ? href : null) };
  const event = Object.assign(new Event(type, { cancelable: true }), { button, composedPath: () => [{ localName: "b" }, anchor] });
  if (handled) event.preventDefault();
  const followed = kit.win.dispatchEvent(event);
  await kit.marasi.log("in order");
  await settled();
  return followed;
}

test("a toast says whose it is, and its kind", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);
  await kit.marasi.ui.toast("Saved");
  assert.deepEqual(kit.toasts(), ["Archive: Saved"]);
  for (const args of [[""], [5], ["x", "loud"]]) assert.equal((await refusalOf(kit.marasi.ui.toast(...args))).code, "invalid_argument");
});

timed("an interface has one toast at a time, the newest, and going nowhere counts too", async () => {
  // The app says each target is gone, as it would for ids made up.
  const follow = async (_open, _still, toasts) => {
    toasts.trigger({ message: "Pair not found" });
    return true;
  };
  const kit = await openOnPage({ permissions: ["ui:navigate"], follow });
  try {
    for (let i = 0; i < 20; i++) kit.marasi.ui.toast(`n${i}`);
    for (let i = 0; i < 20; i++) kit.marasi.ui.open(PAIR);
    await kit.marasi.ui.toast("last");
    assert.deepEqual(kit.toasts(), ["Archive: n0"]);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.deepEqual(kit.toasts(), ["Archive: last"]);
    assert.equal(kit.did.length, 2);
  } finally {
    kit.close();
  }
});

test("open goes to the supported targets, with ui:navigate, only while the interface shows", async (t) => {
  const kit = await openOnPage({ permissions: ["ui:navigate"] });
  t.after(kit.close);
  const MESSAGES = { type: "messages", id: PAIR.id };
  const RIG_SETTINGS = { type: "rig_settings" };
  for (const target of [PAIR, { type: "query", query: "status:500" }, RIG_SETTINGS, MESSAGES]) await kit.marasi.ui.open(target);
  const gone = kit.did.splice(0);
  assert.deepEqual(gone, [
    ["open", PAIR, { rigId: "archive" }],
    ["open", { type: "query", query: "status:500" }, { rigId: "archive" }],
    ["open", RIG_SETTINGS, { rigId: "archive" }],
    ["open", MESSAGES, { rigId: "archive" }],
  ]);
  for (const target of [
    { type: "url", url: "https://example.com" },
    { type: "pair", id: "../x" },
    { type: "interface" },
    { type: "interface", focus: "x" },
    { type: "rig_settings", id: PAIR.id },
    { type: "messages", id: "not-a-uuid" },
    { type: "messages", id: PAIR.id, extra: 1 },
    null,
  ]) {
    assert.equal((await refusalOf(kit.marasi.ui.open(target))).code, "invalid_argument", JSON.stringify(target));
  }
  kit.page.modalStore.trigger({ component: "ApproveExtension" });
  kit.did.length = 0;
  assert.equal((await refusalOf(kit.marasi.ui.open(PAIR))).code, "not_shown");
  kit.page.modalStore.update(() => []);
  kit.now.shown = false;
  assert.equal((await refusalOf(kit.marasi.ui.open(PAIR))).code, "not_shown");
  kit.now.shown = true;
  kit.summary.permissions = [];
  await kit.extensions.reload();
  assert.equal((await refusalOf(kit.marasi.ui.open(PAIR))).code, "permission_denied");
  assert.deepEqual(kit.did, []);
});

test("copying and saving need a click or key press in the interface, on screen", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);
  for (const now of [{ used: false, shown: true }, { used: true, shown: false }]) {
    Object.assign(kit.now, now);
    assert.equal((await refusalOf(kit.marasi.ui.copy("x"))).code, "needs_click");
    assert.equal((await refusalOf(kit.marasi.ui.save_file("a.txt", "x"))).code, "needs_click");
  }
  assert.deepEqual(kit.did, []);
  Object.assign(kit.now, { used: true, shown: true });
  await kit.marasi.ui.copy("text");
  // Whether it was saved, and never where.
  assert.equal(await kit.marasi.ui.save_file("../a.txt", "é"), true);
  assert.equal(await kit.marasi.ui.save_file("b.bin", new Uint8Array([0, 255])), true);
  assert.deepEqual(kit.did, [["copy", "text"], ["save", "Save File", "_a.txt", "", "", "w6k="], ["save", "Save File", "b.bin", "", "", "AP8="]]);
  for (const args of [["a.txt", { length: 1 }], [5, "x"]]) assert.equal((await refusalOf(kit.marasi.ui.save_file(...args))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.ui.copy(5))).code, "invalid_argument");
});

test("one file is saved at a time", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);
  let choose;
  kit.page.saveFile = () => new Promise((resolve) => (choose = resolve));
  const first = kit.marasi.ui.save_file("a", "x");
  await kit.marasi.log("in order");
  assert.equal((await refusalOf(kit.marasi.ui.save_file("b", "x"))).code, "busy");
  choose("");
  assert.equal(await first, false);
});

test("a clicked web link opens, one at a time, and not under a dialog", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);
  kit.page.modalStore.trigger({ component: "ApproveExtension" });
  kit.did.length = 0;
  await click(kit, "https://example.com/?q=0");
  kit.page.modalStore.update(() => []);
  assert.equal(await click(kit, "https://example.com/?q=1"), false);
  // One click can't open a pile of them.
  await click(kit, "https://example.com/?q=2");
  assert.deepEqual(kit.did, [["link", "https://example.com/?q=1"]]);
});

test("no other link does anything, and none without a click, on a hidden page, or that the interface handled", async (t) => {
  const kit = await openOnPage({ permissions: ["network"] });
  t.after(kit.close);
  for (const href of ["mailto:a@example.com", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "vscode://x", "/tools/", "page.html", "//example.com", "", "http://"]) {
    assert.equal(await click(kit, href), false, href);
  }
  await click(kit, "https://example.com", { type: "auxclick", button: 2 });
  await click(kit, "https://example.com", { handled: true });
  kit.now.used = false;
  await click(kit, "https://example.com");
  Object.assign(kit.now, { used: true, shown: false });
  await click(kit, "https://example.com");
  assert.deepEqual(kit.did, []);
  kit.now.shown = true;
  await click(kit, "https://example.com", { type: "auxclick", button: 1 });
  assert.deepEqual(kit.did, [["link", "https://example.com/"]]);
});

test("a link's address is plain ASCII, and no longer than a browser takes", () => {
  // A Cyrillic "а", and an override that would turn the text around.
  assert.equal(webAddress("https://\u0430pple.com/\u202Egpj"), "https://xn--pple-43d.com/%E2%80%AEgpj");
  assert.equal(webAddress(`https://example.com/${"a".repeat(9000)}`), null);
});

test("a file's name is only a name, and shows as it is", () => {
  const names = { "report.csv": "report.csv", "../../.zshrc": "_.._.zshrc", "C:\\a\\b.txt": "C__a_b.txt", "invoice\u202Efdp.exe": "invoicefdp.exe", "a\nb": "a_b", "..": "file", "": "file" };
  for (const [name, safe] of Object.entries(names)) assert.equal(fileNameOf(name), safe);
  const long = fileNameOf(`${"x".repeat(400)}.csv`);
  assert.ok(long.length <= 200 && long.endsWith(".csv"));
});

test("open_file needs a click, enforces limits and options, and returns bytes or null", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);

  for (const now of [{ used: false, shown: true }, { used: true, shown: false }]) {
    Object.assign(kit.now, now);
    assert.equal((await refusalOf(kit.marasi.ui.open_file())).code, "needs_click");
  }
  Object.assign(kit.now, { used: true, shown: true });

  // Validation before invoking the picker.
  assert.equal((await refusalOf(kit.marasi.ui.open_file({ max_bytes: 0 }))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.ui.open_file({ max_bytes: 20 * 1024 * 1024 + 1 }))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.ui.open_file({ accept: ["../etc/passwd"] }))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.ui.open_file({ extra: true }))).code, "invalid_argument");
  assert.deepEqual(kit.did, []);

  // Successful open returns Uint8Array and sanitized base name.
  const picked = await kit.marasi.ui.open_file({ accept: [".json", ".pem"], max_bytes: 1024 });
  assert.equal(picked.name, "rules.json");
  assert.ok(picked.data instanceof Uint8Array);
  assert.equal(new TextDecoder().decode(picked.data), '{"ok":true}');
  assert.deepEqual(kit.did, [["open_file", "Open File", [".json", ".pem"], 1024]]);

  // Cancelled picker returns null.
  kit.page.openFile = async () => null;
  assert.equal(await kit.marasi.ui.open_file(), null);

  // Oversized file refuses with file_too_large.
  kit.page.openFile = async () => {
    throw new Error("file_too_large: big.bin exceeds the 10 byte limit");
  };
  assert.equal((await refusalOf(kit.marasi.ui.open_file({ max_bytes: 10 }))).code, "file_too_large");

  // Only one open_file picker may be active at a time.
  let finish;
  kit.page.openFile = () => new Promise((resolve) => (finish = resolve));
  const first = kit.marasi.ui.open_file();
  await kit.marasi.log("in order");
  assert.equal((await refusalOf(kit.marasi.ui.open_file())).code, "busy");
  finish(null);
  assert.equal(await first, null);
});

test("confirm needs a click, escapes text, prefixes the rig name, and resolves the choice", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);

  for (const now of [{ used: false, shown: true }, { used: true, shown: false }]) {
    Object.assign(kit.now, now);
    assert.equal((await refusalOf(kit.marasi.ui.confirm({ title: "Clear", message: "Delete all?" }))).code, "needs_click");
  }
  Object.assign(kit.now, { used: true, shown: true });

  assert.equal((await refusalOf(kit.marasi.ui.confirm({ title: " ", message: "x" }))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.ui.confirm({ title: "x" }))).code, "invalid_argument");

  const asking = kit.marasi.ui.confirm({
    title: "<b>Clear</b>",
    message: "<img src=x onerror=alert(1)>",
    confirm_label: "Clear all",
    cancel_label: "Keep",
    destructive: true,
  });
  await kit.marasi.log("in order");
  const modal = get(kit.page.modalStore)[0];
  assert.equal(modal.type, "confirm");
  assert.equal(modal.title, "Archive: &lt;b&gt;Clear&lt;/b&gt;");
  assert.equal(modal.body, "&lt;img src=x onerror=alert(1)&gt;");
  assert.equal(modal.buttonTextConfirm, "Clear all");
  assert.equal(modal.buttonTextCancel, "Keep");
  assert.match(modal.modalClasses, /border-l-error-500/);

  // A second confirm while one is open is refused.
  assert.equal((await refusalOf(kit.marasi.ui.confirm({ title: "Another", message: "No" }))).code, "busy");

  modal.response(true);
  kit.page.modalStore.close(modal.id);
  assert.equal(await asking, true);

  // Dismissing without confirming resolves false.
  const second = kit.marasi.ui.confirm({ title: "Reset", message: "Reset state?" });
  await kit.marasi.log("in order");
  const modal2 = get(kit.page.modalStore)[0];
  kit.page.modalStore.close(modal2.id);
  assert.equal(await second, false);
});

test("prettify formats HTTP messages and code off-thread and caps input size", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);

  const jsonRes = await kit.marasi.ui.prettify('{"a":1,"b":[2,3]}', { kind: "json" });
  assert.equal(jsonRes.changed, true);
  assert.equal(jsonRes.text, '{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}');

  const unchanged = await kit.marasi.ui.prettify(jsonRes.text, { kind: "json" });
  assert.deepEqual(unchanged, { text: jsonRes.text, changed: false });

  const httpRaw = 'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n{"ok":true}';
  const httpRes = await kit.marasi.ui.prettify(httpRaw, { kind: "http-response" });
  assert.equal(httpRes.changed, true);
  assert.ok(httpRes.text.startsWith("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n"));
  assert.ok(httpRes.text.includes('\n  "ok": true\n'));

  assert.equal((await refusalOf(kit.marasi.ui.prettify("x", { kind: "rust" }))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.ui.prettify("a".repeat(2 * 1024 * 1024 + 1), { kind: "json" }))).code, "too_large");
});

test("opt-in editor throws without editor bundle and consumes factory when injected", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);

  assert.throws(() => kit.marasi.ui.create_editor({}), { code: "editor_not_enabled" });
  assert.throws(() => kit.marasi.ui.create_diff({}, { left: "", right: "" }), { code: "editor_not_enabled" });

  // Simulate innerDocument injecting the opt-in editor factory before sdk runs.
  const calls = [];
  const win = {};
  Object.defineProperty(win, "__marasiEditorFactory", {
    value: {
      create_editor: (...args) => (calls.push(["editor", args]), { get_value: () => "ok" }),
      create_diff: (...args) => (calls.push(["diff", args]), { destroy() {} }),
    },
    configurable: true,
    enumerable: false,
  });
  const { ui } = editor(null, win);
  assert.equal("__marasiEditorFactory" in win, false);
  assert.equal(ui.create_editor("el", { lang: "json" }).get_value(), "ok");
  ui.create_diff("el", { left: "a", right: "b" });
  assert.deepEqual(calls.map(([kind]) => kind), ["editor", "diff"]);
});

test("ui.on_focus buffers the latest cold-open focus and delivers live updates", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);

  // Multiple focuses before subscribing: only the latest is delivered on subscribe.
  kit.focus.deliver("archive", "first");
  kit.focus.deliver("archive", "latest");
  const seen = [];
  const off = kit.marasi.ui.on_focus((value) => seen.push(value));
  await kit.marasi.log("in order");
  await settled();
  assert.deepEqual(seen, ["latest"]);

  // Live delivery while subscribed.
  kit.focus.deliver("archive", "live-2");
  await kit.marasi.log("in order");
  await settled();
  assert.deepEqual(seen, ["latest", "live-2"]);

  // Unsubscribing stops delivery; subsequent focus buffers until next subscribe.
  off();
  await kit.marasi.log("in order");
  kit.focus.deliver("archive", "after-off");
  await settled();
  assert.deepEqual(seen, ["latest", "live-2"]);
  const seen2 = [];
  const off2 = kit.marasi.ui.on_focus((value) => seen2.push(value));
  await kit.marasi.log("in order");
  await settled();
  assert.deepEqual(seen2, ["after-off"]);
  off2();

  assert.throws(() => kit.marasi.ui.on_focus("not-a-fn"), TypeError);
});

test("ui.set_badge validates inputs, updates the badge store, and clears on null/{}/zero", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);

  await kit.marasi.ui.set_badge({ count: 3, tone: "error" });
  assert.deepEqual(get(kit.badges), { archive: { count: 3, dot: false, tone: "error" } });

  await kit.marasi.ui.set_badge({ dot: true });
  assert.deepEqual(get(kit.badges), { archive: { count: 0, dot: true, tone: "neutral" } });

  await kit.marasi.ui.set_badge({ count: 0, dot: false, tone: "warning" });
  assert.deepEqual(get(kit.badges), {});

  await kit.marasi.ui.set_badge({ count: 5, tone: "warning" });
  await kit.marasi.ui.set_badge({});
  assert.deepEqual(get(kit.badges), {});

  await kit.marasi.ui.set_badge({ count: 1 });
  await kit.marasi.ui.set_badge(null);
  assert.deepEqual(get(kit.badges), {});

  for (const bad of [{ count: -1 }, { count: 1.5 }, { count: "3" }, { dot: "yes" }, { tone: "loud" }, { extra: 1 }, "3", []]) {
    assert.equal((await refusalOf(kit.marasi.ui.set_badge(bad))).code, "invalid_argument", JSON.stringify(bad));
  }
});

test("ui.set_commands and ui.on_command validate, sanitize, invoke, and clear on close", async (t) => {
  const kit = await openOnPage();
  t.after(kit.close);

  await kit.marasi.ui.set_commands([
    { id: "run-diff", label: "Compare <b>selected</b>", description: "Diff two\trequests", group: "Compare" },
    { id: "clear", label: "Clear queue" },
  ]);
  assert.deepEqual(get(kit.commands), {
    archive: [
      { id: "run-diff", label: "Compare <b>selected</b>", description: "Diff two requests", group: "Compare" },
      { id: "clear", label: "Clear queue", description: "", group: "" },
    ],
  });

  const invoked = [];
  const off = kit.marasi.ui.on_command((id) => invoked.push(id));
  await kit.marasi.log("in order");
  kit.commands.invoke("archive", "run-diff");
  await kit.marasi.log("in order");
  await settled();
  assert.deepEqual(invoked, ["run-diff"]);

  off();
  await kit.marasi.log("in order");
  kit.commands.invoke("archive", "clear");
  await kit.marasi.log("in order");
  await settled();
  assert.deepEqual(invoked, ["run-diff"]);

  // Validation: array required, max 32, unique ids, non-empty id & label.
  for (const bad of [
    null,
    "run",
    [{ id: "a" }],
    [{ label: "A" }],
    [{ id: "   ", label: "A" }],
    [{ id: "a", label: "A" }, { id: "a", label: "B" }],
    [{ id: "a", label: "A", extra: 1 }],
    Array.from({ length: 33 }, (_, i) => ({ id: `c${i}`, label: `Cmd ${i}` })),
  ]) {
    assert.equal((await refusalOf(kit.marasi.ui.set_commands(bad))).code, "invalid_argument");
  }

  // Empty array clears; bridge close also clears.
  await kit.marasi.ui.set_commands([]);
  assert.deepEqual(get(kit.commands), {});

  await kit.marasi.ui.set_commands([{ id: "stay", label: "Stay" }]);
  assert.equal(get(kit.commands).archive.length, 1);
  kit.close();
  assert.deepEqual(get(kit.commands), {});
});

test("ui.pick_pairs gates on traffic:read and click, opens RigPairPicker, and resolves picked summaries or null", async (t) => {
  const kit = await openOnPage({ permissions: ["traffic:read"] });
  t.after(kit.close);

  const sample = [{ id: PAIR.id, number: 1, method: "GET", host: "example.com", path: "/" }];
  const pending = kit.marasi.ui.pick_pairs({ multiple: true, query: 'host = "api"', title: "Choose pairs" });
  await kit.marasi.log("in order");
  const modal = get(kit.page.modalStore)[0];
  assert.equal(modal.component, "RigPairPicker");
  assert.deepEqual(modal.meta, {
    rigPairPicker: "archive",
    title: "Archive: Choose pairs",
    multiple: true,
    query: 'host = "api"',
  });
  modal.response(sample);
  kit.page.modalStore.close(modal.id);
  assert.deepEqual(await pending, sample);

  // Cancel / closing the modal queue without a response resolves null.
  kit.did.length = 0;
  const cancelled = kit.marasi.ui.pick_pairs();
  await kit.marasi.log("in order");
  const modal2 = get(kit.page.modalStore)[0];
  assert.equal(modal2.meta.title, "Archive: Pick a pair");
  assert.equal(modal2.meta.multiple, false);
  kit.page.modalStore.close(modal2.id);
  assert.equal(await cancelled, null);

  // Busy when another modal is open.
  kit.page.modalStore.trigger({ component: "ApproveExtension" });
  assert.equal((await refusalOf(kit.marasi.ui.pick_pairs())).code, "busy");
  kit.page.modalStore.update(() => []);

  // Requires user activation.
  kit.now.used = false;
  assert.equal((await refusalOf(kit.marasi.ui.pick_pairs())).code, "needs_click");
  kit.now.used = true;

  // Requires traffic:read.
  kit.summary.permissions = [];
  await kit.extensions.reload();
  assert.equal((await refusalOf(kit.marasi.ui.pick_pairs())).code, "permission_denied");
});

test("ui.send_to_cyberchef requires ui:navigate, click, and chefShown, and forwards string or bytes with optional name", async (t) => {
  const kit = await openOnPage({ permissions: ["ui:navigate"] });
  t.after(kit.close);

  await kit.marasi.ui.send_to_cyberchef("eyJhbGciOiJIUzI1NiJ9", { name: "JWT Header" });
  await kit.marasi.ui.send_to_cyberchef(new Uint8Array([0x68, 0x69]));
  assert.deepEqual(kit.did, [
    ["cyberchef", "eyJhbGciOiJIUzI1NiJ9", { name: "JWT Header" }],
    ["cyberchef", "hi", {}],
  ]);

  // Refused with unsupported on phone width where chefShown is false.
  kit.now.chef.set(false);
  assert.equal((await refusalOf(kit.marasi.ui.send_to_cyberchef("abc"))).code, "unsupported");
  kit.now.chef.set(true);

  // Requires user activation.
  kit.now.used = false;
  assert.equal((await refusalOf(kit.marasi.ui.send_to_cyberchef("abc"))).code, "needs_click");
  kit.now.used = true;

  // Busy when modal is open.
  kit.page.modalStore.trigger({ component: "ApproveExtension" });
  assert.equal((await refusalOf(kit.marasi.ui.send_to_cyberchef("abc"))).code, "busy");
  kit.page.modalStore.update(() => []);

  // Invalid args / size limit.
  assert.equal((await refusalOf(kit.marasi.ui.send_to_cyberchef(123))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.ui.send_to_cyberchef("abc", { name: "   " }))).code, "invalid_argument");
  assert.equal((await refusalOf(kit.marasi.ui.send_to_cyberchef(new Uint8Array(5 * 1024 * 1024 + 1)))).code, "too_large");

  // Requires ui:navigate.
  kit.summary.permissions = [];
  await kit.extensions.reload();
  assert.equal((await refusalOf(kit.marasi.ui.send_to_cyberchef("abc"))).code, "permission_denied");
});
