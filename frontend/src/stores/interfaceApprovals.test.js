// What runs on this device without being asked, over the real extensions
// store, a fake Marasi that serves the HTML and a fake device that keeps
// approvals as the Go app does (app_interface_approval_test.go). A binding
// never answers with null for a list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, readable, writable } from "svelte/store";
import { createExtensionsApi } from "./extensionsApi.js";
import { createExtensionsStore } from "./createExtensionsStore.js";
import { createInterfaceApprovals } from "./createInterfaceApprovals.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const HTML = "<h1>Notes</h1>";
const manifest = { id: "acme/notes", name: "Notes", clients: { "marasi-app": { ui: "assets/index.html", sdk: 1 } } };
const reviewed = { id: "n", digest: "d1", packageId: "acme/notes", permissions: ["traffic:read"], manifest };
const entry = (fields) => ({ ...reviewed, ui: "assets/index.html", ...fields });
const settled = () => new Promise((resolve) => setImmediate(resolve));

async function setup(fields = {}, allowed = readable(true)) {
  const marasi = { html: HTML, served: 0, extension: { id: "n", name: "Notes", package_id: "acme/notes", status: "enabled", enabled: true, digest: "d1", extension_token: "t", permissions: ["traffic:read"], ...fields } };
  const routes = {
    "GET /service/status": () => ({ project: "/p/one.marasi", project_token: "run.1" }),
    "GET /extensions": () => ({ items: [marasi.extension] }),
    "GET /extensions/n/assets/index.html": () => {
      marasi.served++;
      return typeof marasi.html === "string" ? new TextEncoder().encode(marasi.html) : marasi.html;
    },
  };
  const extensions = createExtensionsStore(createExtensionsApi(fakeServiceClient(routes)));
  await extensions.load();
  const saved = [];
  const device = {
    review: async (extension, html, permissions) => {
      const own = saved.filter((a) => a.extension === extension);
      const covering = saved.filter((a) => a.html === html && permissions.every((p) => a.permissions.includes(p)));
      return { approved: covering.length > 0, background: covering.some((a) => a.background), known: own.length > 0, permissions: own.at(-1)?.permissions ?? [], last_background: own.at(-1)?.background ?? false };
    },
    approve: async (extension, html, permissions, background = false) => void saved.push({ extension, html, permissions, background }),
  };
  const approvals = createInterfaceApprovals(extensions, device, allowed);
  const change = (now) => extensions.onChanged(Object.assign(marasi.extension, now));
  return { marasi, routes, extensions, approvals, device, saved, change };
}

test("approving an extension approves the HTML it is served with, as reviewed", async () => {
  const { approvals, saved } = await setup();
  assert.deepEqual(await approvals.review(entry(), HTML), { approved: false, watched: false, agreed: false, permissions: null });
  approvals.cover(reviewed);
  // An Open right after waits for it.
  assert.equal((await approvals.review(entry(), HTML)).approved, true);
  assert.deepEqual(saved, [{ extension: "acme/notes", html: HTML, permissions: ["traffic:read"], background: false }]);
  assert.deepEqual(await approvals.review(entry(), `${HTML}<script>`), { approved: false, watched: false, agreed: false, permissions: ["traffic:read"] });
  assert.equal((await approvals.review(entry({ permissions: ["traffic:read", "network"] }), HTML)).approved, false);
});

test("one that is off is approved once it is turned on, at the version that was reviewed", async () => {
  const off = { status: "disabled", enabled: false };
  const later = await setup(off);
  later.approvals.cover(reviewed);
  await settled();
  assert.equal(later.marasi.served, 0);
  later.change({ status: "enabled", enabled: true });
  await settled();
  assert.deepEqual(later.saved.map((a) => a.html), [HTML]);

  const replaced = await setup(off);
  replaced.approvals.cover(reviewed);
  replaced.change({ status: "enabled", enabled: true, digest: "d2" });
  replaced.change({ digest: "d1" });
  await settled();
  assert.deepEqual([replaced.saved, replaced.marasi.served], [[], 0]);
});

test("with interfaces off, the extension's approval doesn't cover its interface, which asks once they are on", async () => {
  const allowed = writable(false);
  const { marasi, approvals, saved } = await setup({}, allowed);
  approvals.cover(reviewed);
  allowed.set(true);
  await settled();
  assert.deepEqual([saved, marasi.served, (await approvals.review(entry(), HTML)).approved], [[], 0, false]);
});

test("HTML that came after another version took its place isn't approved", async () => {
  const { marasi, approvals, saved, change } = await setup();
  marasi.html = new Promise((resolve) => (marasi.answer = resolve));
  approvals.cover(reviewed);
  change({ digest: "d2" });
  marasi.answer(new TextEncoder().encode("<h1>Other</h1>"));
  await settled();
  assert.deepEqual(saved, []);
});

test("HTML that couldn't be read leaves the interface to ask", async (t) => {
  t.mock.method(console, "error", () => {});
  const { marasi, approvals, saved } = await setup();
  marasi.html = { status: 500, body: { error: "internal_server_error" } };
  approvals.cover(reviewed);
  assert.deepEqual([await approvals.review(entry(), HTML), saved], [{ approved: false, watched: false, agreed: false, permissions: null }, []]);
});

test("an approval that lands while the device answers a review counts", async () => {
  const { approvals, device } = await setup();
  const { review } = device;
  device.review = async (...args) => {
    device.review = review;
    const before = await review(...args);
    await approvals.approve(entry(), HTML);
    return before;
  };
  assert.equal((await approvals.review(entry(), HTML)).approved, true);
});

test("an approval tells the pages that ask", async () => {
  const { approvals } = await setup();
  const before = get(approvals);
  await approvals.approve(entry(), HTML);
  assert.notEqual(get(approvals), before);
  assert.equal((await approvals.review(entry(), HTML)).approved, true);
});

// A second version, from `push --watch` unless `fields` say otherwise.
const NEXT = "<h1>Notes, saved again</h1>";
const next = { digest: "d2", development: true };

test("a watched version may run after one approval, and never counts as approved itself", async () => {
  const { approvals, saved, change } = await setup({ development: true });
  // The first Open asks, whatever the mark says.
  assert.deepEqual(await approvals.review(entry(), HTML), { approved: false, watched: false, agreed: false, permissions: null });
  await approvals.approve(entry(), HTML);
  change(next);
  assert.deepEqual(await approvals.review(entry(next), NEXT), { approved: false, watched: true, agreed: false, permissions: ["traffic:read"] });

  // A normal install of the same bytes only takes the mark away.
  const told = get(approvals);
  change({ development: undefined });
  assert.notEqual(get(approvals), told, "the page that runs it hears of it");
  assert.deepEqual(await approvals.review(entry(next), NEXT), { approved: false, watched: false, agreed: false, permissions: ["traffic:read"] });
  change({ digest: "d3" });
  assert.equal((await approvals.review(entry({ digest: "d3" }), NEXT)).watched, false);
  assert.deepEqual(saved.map((a) => a.html), [HTML]);
});

test("the mark doesn't skip the question for more than was approved", async () => {
  const asks = async (what, { approved = {}, now = {}, seen = {} }) => {
    const { approvals, change } = await setup();
    for (const one of [approved].flat()) await approvals.approve(entry(one), HTML);
    change({ ...next, ...now });
    const { approved: runs, watched } = await approvals.review(entry({ digest: "d2", ...seen }), NEXT);
    assert.deepEqual([runs, watched], [false, false], what);
  };
  const more = { permissions: ["network", "traffic:read"] };
  await asks("a permission more", { now: more, seen: more });
  await asks("a permission more, that the page wasn't told of", { now: more });
  await asks("one that only an older approval had", { approved: [more, {}], now: more, seen: more });
  await asks("another package's approval", { approved: { packageId: "acme/other" } });
  await asks("a package that claims the mark itself", { now: { development: undefined }, seen: { development: true, manifest: { ...manifest, development: true } } });
  await asks("a mark that isn't true", { now: { development: "false" } });
  await asks("the mark of another version", { now: { digest: "d3" } });
  await asks("one that is off", { now: { status: "disabled", enabled: false } });
});

test("a mark that goes while the approvals are read doesn't count", async () => {
  const { approvals, change } = await setup();
  await approvals.approve(entry(), HTML);
  change(next);
  const review = approvals.review(entry(next), NEXT);
  change({ development: undefined });
  assert.equal((await review).watched, false);
});

test("one starts with the project only when the approval it runs by said so", async () => {
  const starting = { ...manifest, clients: { "marasi-app": { ...manifest.clients["marasi-app"], background: true } } };
  const { marasi, approvals, change } = await setup();
  await approvals.approve(entry(), HTML);
  // The same HTML, in a version that asks to: it isn't asked about, and doesn't start.
  const now = entry({ digest: "d2", manifest: starting, background: true, status: "enabled" });
  change({ digest: "d2" });
  assert.deepEqual(await approvals.review(now, HTML), { approved: true, watched: false, agreed: false, permissions: ["traffic:read"] });
  assert.equal(await approvals.agreed(now), false);
  // Nor does a watched one, by the package's last approval.
  change(next);
  assert.deepEqual(await approvals.review(now, NEXT), { approved: false, watched: true, agreed: false, permissions: ["traffic:read"] });

  // A prompt that said so covers both.
  approvals.cover({ ...now, manifest: starting });
  assert.equal(await approvals.agreed(now), true);
  assert.equal((await approvals.review(now, NEXT)).agreed, true);
  // One that is off serves no HTML.
  change({ status: "disabled", enabled: false });
  const { served } = marasi;
  assert.deepEqual([await approvals.agreed({ ...now, status: "disabled" }), marasi.served], [true, served]);
});
