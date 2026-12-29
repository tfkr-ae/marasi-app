// An interface and the app's page: toasts, navigation, copying, saving and
// links (parts/page.js), over the real SDK, port and bridge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { timed } from "../../testTime.js";
import { fileNameOf, splitAddress, webAddress } from "./address.js";
import { openInterface, refusalOf } from "./testKit.js";

const settled = () => new Promise((resolve) => setImmediate(resolve));
const PAIR = { type: "pair", id: "0190b5c0-0000-7000-8000-000000000001" };

// The app's page: what it was asked to do, in `did`.
async function openOnPage({ used = true, shown = true, follow, ...options } = {}) {
  const did = [];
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
        const closing = get({ subscribe }).find((item) => item.id === id);
        update((items) => items.filter((item) => item.id !== id));
        closing?.callback?.({ id, status: "closed" });
      },
    };
  };
  const page = {
    toastStore: queue("toast"),
    modalStore: queue("modal"),
    followerFor: (toasts) => async (open, still) => (follow ? follow(open, still, toasts) : still() && Boolean(did.push(["open", open]))),
    copyText: async (text) => void did.push(["copy", text]),
    saveFile: async (...args) => (did.push(["save", ...args]), "/home/r/a.txt"),
    openLink: async (address) => void did.push(["link", address]),
  };
  const now = { used, shown };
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

test("open goes to the five targets, with ui:navigate, only while the interface shows", async (t) => {
  const kit = await openOnPage({ permissions: ["ui:navigate"] });
  t.after(kit.close);
  for (const target of [PAIR, { type: "query", query: "status:500" }]) await kit.marasi.ui.open(target);
  const gone = kit.did.splice(0);
  assert.deepEqual(gone, [["open", PAIR], ["open", { type: "query", query: "status:500" }]]);
  for (const target of [{ type: "url", url: "https://example.com" }, { type: "pair", id: "../x" }, null]) assert.equal((await refusalOf(kit.marasi.ui.open(target))).code, "invalid_argument");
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

test("a clicked web link opens at once when the extension may send data out", async (t) => {
  for (const permission of ["network", "hooks:write"]) {
    const kit = await openOnPage({ permissions: [permission] });
    t.after(kit.close);
    assert.equal(await click(kit, "https://example.com/?q=1"), false);
    // One click can't open a pile of them.
    await click(kit, "https://example.com/?q=2");
    assert.deepEqual(kit.did, [["link", "https://example.com/?q=1"]]);
  }
});

test("without that, the app asks first, one prompt at a time, gone with its interface", async (t) => {
  const kit = await openOnPage({ permissions: ["traffic:read"] });
  t.after(kit.close);
  await click(kit, "https://example.com/?q=1");
  await click(kit, "https://example.com/?q=2");
  const [[what, modal], ...more] = kit.did;
  assert.deepEqual([what, modal.component, modal.meta.address, modal.meta.name, more], ["modal", "OpenLink", "https://example.com/?q=1", "Archive", []]);
  kit.summary.status = "disabled";
  await kit.extensions.reload();
  assert.deepEqual(get(kit.page.modalStore), []);

  // Once it is answered, the dialogs are left alone: Skeleton builds the open
  // one again at any update, and WebKitGTK never got out of that when the
  // connection was switched in it.
  const answered = await openOnPage({ permissions: ["traffic:read"] });
  await click(answered, "https://example.com/");
  answered.page.modalStore.update(() => []);
  answered.page.modalStore.trigger({ component: "Connections" });
  let updates = -1;
  t.after(answered.page.modalStore.subscribe(() => updates++));
  answered.close();
  assert.equal(updates, 0);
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

test("the prompt's address is plain ASCII, and its parts say where it really goes", () => {
  const parts = (text) => splitAddress(webAddress(text));
  assert.deepEqual(parts("https://google.com@evil.example:8443/a?b#c"), { before: "https://google.com@", host: "evil.example:8443", after: "/a?b#c" });
  assert.deepEqual(parts("HTTPS://user:evil.example@evil.example"), { before: "https://user:evil.example@", host: "evil.example", after: "/" });
  assert.deepEqual(parts("http://[::1]:80/"), { before: "http://", host: "[::1]", after: "/" });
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
