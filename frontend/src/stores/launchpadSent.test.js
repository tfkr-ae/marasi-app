// How an entry was sent, and what picking it brings, at the Launchpad's main
// seam: the real store over the real API mapping and a fake service client.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { createLaunchpadApi } from "./launchpadApi.js";
import { createLaunchpadStore, isDraftDirty, offersSent, sendOf, viewOf } from "./createLaunchpadStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const base64 = (from) => Buffer.from(from).toString("base64");
const textOf = (id) => `GET /${id} HTTP/1.1\r\nHost: ${id}.test\r\n\r\n`;
const BINARY = base64([...Buffer.from(textOf("bin")), 0xad, 0x9c, 0x00]);

// Metadata as Marasi stores it (launch_raw_direct.go, launchpad.go).
const EDGE = { host: "10.0.0.5", port: 9443, tls: true, sni: "front.test", alpn: ["h2", "http/1.1"] };
const EDGE_BODY = { mode: "raw", target: EDGE };
const ENTRIES = {
  plain: { scheme: "http" },
  secure: { scheme: "https" },
  raw: { scheme: "https", metadata: { raw: true, target: EDGE, negotiated_alpn: "h2" } },
  target: { scheme: "http", metadata: { target: { host: "::1", port: 8080, tls: false } } },
  bin: { scheme: "http", raw: BINARY },
};

// Launchpads lp1, with `entries` in that order (its last seeds the draft),
// and lp2, which holds "secure" alone.
function setup({ advanced = true, entries = ["raw", "target", "secure", "plain"], routes = {} } = {}) {
  const lists = { lp1: [...entries], lp2: ["secure"] };
  let launches = 0;
  const base = {
    "GET /launchpad": () => ({ items: Object.keys(lists).map((id) => ({ id, name: id, entry_count: lists[id].length })) }),
    "GET /launch": { items: [] },
    "GET /launch/connection": { items: [] },
    "POST /traffic/bulk/unlink": (_, { selection, launchpad_id }) => {
      lists[launchpad_id] = lists[launchpad_id].filter((id) => !selection.ids.includes(id));
      return { count: selection.ids.length };
    },
  };
  for (const id of Object.keys(lists)) {
    base[`GET /launchpad/${id}`] = () => ({ items: lists[id].map((entry, i) => ({ id: entry, number: i + 1, status_code: 200 })) });
    base[`POST /launchpad/${id}/launch`] = () => ({ launch_id: `launched-${++launches}`, status: "pending" });
  }
  for (const [id, { scheme, metadata = {}, raw = base64(textOf(id)) }] of Object.entries(ENTRIES)) {
    base[`GET /traffic/${id}`] = { id, metadata, request: { scheme, host: `${id}.test`, raw }, response: { status_code: 200, raw: "" } };
  }
  const client = fakeServiceClient({ ...base, ...routes });
  const store = createLaunchpadStore(createLaunchpadApi(client), { advanced: writable(advanced) });
  const launched = () => client.calls.filter((call) => call.method === "POST" && call.path.endsWith("/launch")).map((call) => call.body);
  const draft = () => get(store).draftsByLaunchpad.lp1;
  const offers = () => offersSent(get(store), "lp1");
  return { store, client, launched, draft, offers };
}

test("a picked entry is launched as it was sent", async () => {
  const { store, launched } = setup();
  await store.populate();
  for (const id of ["raw", "target", "secure", "plain"]) {
    await store.selectEntry("lp1", id);
    await store.launch("lp1");
  }
  assert.deepEqual(launched(), [
    { raw: base64(textOf("raw")), ...EDGE_BODY },
    { raw: base64(textOf("target")), target: { host: "::1", port: 8080, tls: false } },
    { raw: base64(textOf("secure")), scheme: "https" },
    { raw: base64(textOf("plain")), scheme: "http" },
  ]);
});

test("an entry that offered no ALPN offers none again", async () => {
  const target = { host: "10.0.0.5", port: 443, tls: true, alpn: [] };
  const { store, launched, offers } = setup({
    entries: ["raw"],
    routes: { "GET /traffic/raw": { id: "raw", metadata: { raw: true, target, negotiated_alpn: "" }, request: { scheme: "https", raw: base64("x") }, response: {} } },
  });
  await store.populate();
  assert.equal(offers(), false);
  await store.launch("lp1");
  assert.deepEqual(launched()[0].target, target);
});

test("the newest entry seeds the draft with how it was sent, as after a restart", async () => {
  const { store, launched } = setup({ entries: ["plain", "raw"] });
  await store.populate();
  assert.equal(viewOf(get(store), "lp1"), "raw");
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: base64(textOf("raw")), ...EDGE_BODY }]);
});

test("what is changed after a pick stays, until another entry is picked", async () => {
  const { store, draft } = setup();
  await store.populate();
  await store.selectEntry("lp1", "raw");
  store.setTarget("lp1", "http://mine.test:1/");
  store.setView("lp1", "http");
  await store.selectEntry("lp1", "raw");
  await store.selectLaunchpad("lp2");
  await store.selectLaunchpad("lp1");
  await store.populate();
  store.setAdvanced(false);
  store.setAdvanced(true);
  assert.equal(sendOf(get(store), "lp1").target, "mine.test:1");
  assert.equal(draft().useHttps, false);
  assert.equal(viewOf(get(store), "lp1"), "http");
  await store.selectEntry("lp1", "plain");
  assert.equal(sendOf(get(store), "lp1").target, "");
  await store.selectEntry("lp1", "raw");
  assert.equal(sendOf(get(store), "lp1").target, "10.0.0.5:9443");
});

test("turning Advanced on takes how the open entry was sent", async () => {
  const { store, launched } = setup({ advanced: false });
  await store.populate();
  await store.selectEntry("lp1", "raw");
  store.setAdvanced(true);
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: base64(textOf("raw")), ...EDGE_BODY }]);
});

test("turning Advanced on takes nothing over an unsaved draft", async () => {
  const { store, draft, offers } = setup({ advanced: false });
  await store.populate();
  await store.selectEntry("lp1", "raw");
  store.updateDraft("lp1", textOf("mine"));
  store.setAdvanced(true);
  assert.equal(viewOf(get(store), "lp1"), "http");
  assert.equal(sendOf(get(store), "lp1").target, "");
  assert.equal(draft().useHttps, true);
  assert.equal(offers(), true);
});

test("an entry picked while Advanced was off is taken when it turns on, though it was taken before", async () => {
  const { store } = setup();
  await store.populate();
  await store.selectEntry("lp1", "raw");
  store.setTarget("lp1", "mine.test:1");
  store.setAdvanced(false);
  await store.selectEntry("lp1", "plain");
  await store.selectEntry("lp1", "raw");
  store.setAdvanced(true);
  assert.equal(sendOf(get(store), "lp1").target, "10.0.0.5:9443");
});

// The entry of launch `id`, stored as sent to `target`.
const launchedPair = (id, raw, metadata) => ({ [`GET /traffic/${id}`]: { id, metadata, request: { scheme: "http", raw }, response: null } });

test("the entry of the launchpad's own launch changes nothing, also what was set since", async () => {
  const sent = { raw: true, target: { host: "one.test", port: 1, tls: false } };
  const { store, offers } = setup({ routes: launchedPair("launched-1", base64(textOf("plain")), sent) });
  await store.populate();
  store.setView("lp1", "raw");
  store.setTarget("lp1", "one.test:1");
  store.setSend("lp1", { wait: "50" });
  await store.launch("lp1");
  store.setTarget("lp1", "two.test:2");
  await store.onRequest({ ID: "launched-1" });
  assert.equal(get(store).selectedEntryByLaunchpad.lp1, "launched-1");
  assert.equal(sendOf(get(store), "lp1").target, "two.test:2");
  assert.equal(sendOf(get(store), "lp1").wait, "50");
  assert.equal(offers(), true);
  store.setAdvanced(false);
  store.setAdvanced(true);
  assert.equal(sendOf(get(store), "lp1").target, "two.test:2", "nor when Advanced turns on again");
  store.setTarget("lp1", "one.test:1");
  assert.equal(offers(), false);
});

test("a launch made with Advanced off is taken as the plain one it was when Advanced turns on", async () => {
  const { store, launched } = setup({ routes: launchedPair("launched-1", base64(textOf("plain")), {}) });
  await store.populate();
  store.setTarget("lp1", "one.test:1");
  store.setAdvanced(false);
  await store.launch("lp1");
  await store.onRequest({ ID: "launched-1" });
  store.setAdvanced(true);
  await store.launch("lp1");
  assert.deepEqual(launched()[1], launched()[0]);
});

test("cancelling the question about an unsaved draft leaves the edit and the settings", async () => {
  const { store, draft } = setup();
  await store.populate();
  store.updateDraft("lp1", textOf("mine"));
  store.setTarget("lp1", "mine.test:1");
  const before = draft();
  assert.deepEqual(await store.selectEntry("lp1", "raw"), { needsConfirm: true });
  assert.deepEqual(draft(), before);
  await store.selectEntry("lp1", "raw", { force: true });
  assert.equal(sendOf(get(store), "lp1").target, "10.0.0.5:9443");
});

test("with Advanced off, a pick keeps the launchpad's HTTPS and launches plainly", async () => {
  const { store, launched } = setup({ advanced: false });
  await store.populate();
  await store.selectEntry("lp1", "raw");
  await store.launch("lp1");
  store.setUseHttps("lp1", false);
  await store.selectEntry("lp1", "secure");
  await store.launch("lp1");
  assert.deepEqual(launched(), [
    { raw: base64(textOf("raw")), scheme: "https" },
    { raw: base64(textOf("secure")), scheme: "http" },
  ]);
});

test("a Marasi that needs an update takes nothing, and offers no Use", async () => {
  const { store, launched, offers } = setup({ routes: { "GET /launch/connection": { status: 404, body: null } } });
  await store.populate();
  await store.selectEntry("lp1", "raw");
  assert.equal(offers(), false);
  store.useSent("lp1");
  await store.launch("lp1");
  assert.deepEqual(Object.keys(launched()[0]), ["raw", "scheme"]);
});

test("Use is offered only while the draft would be sent another way, and takes the entry's again", async () => {
  const { store, launched, offers } = setup();
  await store.populate();
  await store.selectEntry("lp1", "raw");
  assert.equal(offers(), false);
  const changes = {
    target: () => store.setTarget("lp1", "10.0.0.5:1"),
    https: () => store.setUseHttps("lp1", false),
    sni: () => store.setSend("lp1", { sni: "" }),
    alpn: () => store.setSend("lp1", { alpn: "h2" }),
    view: () => store.setView("lp1", "http"),
  };
  for (const [what, change] of Object.entries(changes)) {
    change();
    assert.equal(offers(), true, what);
    store.useSent("lp1");
    assert.equal(offers(), false, what);
  }
  store.setView("lp1", "hex");
  store.setSend("lp1", { wait: "100", alpn: " h2, http/1.1" });
  assert.equal(offers(), false, "Hex sends as Raw does, and Marasi doesn't record the read time");
  store.setSend("lp1", { wait: "" });
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: base64(textOf("raw")), ...EDGE_BODY }]);
});

test("Use keeps an unsaved edit", async () => {
  const { store, launched } = setup();
  await store.populate();
  await store.selectEntry("lp1", "raw");
  store.setView("lp1", "http");
  store.updateDraft("lp1", textOf("mine"));
  store.useSent("lp1");
  assert.equal(isDraftDirty(get(store), "lp1"), true);
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: base64(textOf("mine")), ...EDGE_BODY }]);
});

test("Use with Advanced off turns it on with the entry's settings", async () => {
  const { store, offers, launched } = setup();
  await store.populate();
  await store.selectEntry("lp1", "target");
  store.setTarget("lp1", "mine.test:1");
  store.setAdvanced(false);
  assert.equal(offers(), true);
  store.useSent("lp1");
  assert.equal(get(store).advanced, true);
  assert.equal(offers(), false);
  await store.launch("lp1");
  assert.deepEqual(launched()[0].target, { host: "::1", port: 8080, tls: false });
});

test("a plain entry is one to go back to with Advanced on, and says nothing with it off", async () => {
  const { store, offers } = setup();
  await store.populate();
  assert.equal(offers(), false);
  store.updateDraft("lp1", textOf("mine"));
  assert.equal(offers(), false, "a plain launch follows the Host it has");
  store.setTarget("lp1", "10.0.0.5:9001");
  assert.equal(offers(), true);
  store.setAdvanced(false);
  assert.equal(offers(), false);
  store.setAdvanced(true);
  store.useSent("lp1");
  assert.equal(sendOf(get(store), "lp1").target, "");
});

test("a target that is only the Host written out is the same way of sending", async () => {
  const metadata = { raw: true, target: { host: "raw.test", port: 443, tls: true } };
  const { store, offers } = setup({
    entries: ["raw"],
    routes: { "GET /traffic/raw": { id: "raw", metadata, request: { scheme: "https", raw: base64(textOf("raw")) }, response: {} } },
  });
  await store.populate();
  store.setTarget("lp1", "");
  assert.equal(offers(), false);
  store.updateDraft("lp1", textOf("other"));
  assert.equal(offers(), true);
});

test("a plain entry whose bytes aren't text opens in Hex, with nothing to use", async () => {
  const { store, launched, offers } = setup({ entries: ["raw", "bin"] });
  await store.populate();
  assert.equal(viewOf(get(store), "lp1"), "hex");
  assert.equal(offers(), false);
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: BINARY, mode: "raw", target: { host: "bin.test", tls: false } }]);
  await store.selectEntry("lp1", "raw");
  assert.equal(viewOf(get(store), "lp1"), "hex", "a raw entry stays in the raw view that is open");
});

test("a pick from Hex opens a plain entry in HTTP", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setView("lp1", "hex");
  await store.selectEntry("lp1", "secure");
  assert.equal(viewOf(get(store), "lp1"), "http");
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: base64(textOf("secure")), scheme: "https" }]);
});

test("Use of a plain entry leaves Hex, but not for bytes that aren't text", async () => {
  const { store, offers } = setup();
  await store.populate();
  store.setView("lp1", "hex");
  assert.equal(offers(), true);
  store.useSent("lp1");
  assert.equal(viewOf(get(store), "lp1"), "http");
  store.setView("lp1", "hex");
  store.updateHex("lp1", "ff");
  store.setTarget("lp1", "mine.test:1");
  store.useSent("lp1");
  assert.equal(viewOf(get(store), "lp1"), "hex");
  assert.equal(sendOf(get(store), "lp1").target, "");
});

test("removing the draft's entry brings how the one it is seeded from next was sent", async () => {
  const { store } = setup({ entries: ["raw", "plain"] });
  await store.populate();
  await store.removeEntries("lp1", ["plain"]);
  assert.equal(viewOf(get(store), "lp1"), "raw");
  assert.equal(sendOf(get(store), "lp1").target, "10.0.0.5:9443");
});

test("a raw launch that ends without a reply is read again, for the protocol the origin chose", async () => {
  let metadata = { raw: true, target: EDGE };
  const { store } = setup({ routes: { "GET /traffic/launched-1": () => ({ id: "launched-1", metadata, request: { scheme: "https", raw: base64("x") }, response: null }) } });
  await store.populate();
  await store.launch("lp1");
  await store.onRequest({ ID: "launched-1" });
  assert.equal(get(store).detailsById["launched-1"].Metadata.negotiated_alpn, undefined);
  metadata = { ...metadata, negotiated_alpn: "h2" };
  await store.onLaunchFinished({ ID: "launched-1", LaunchpadID: "lp1", Status: "completed" });
  assert.equal(get(store).detailsById["launched-1"].Metadata.negotiated_alpn, "h2");
});

test("another client's raw launch that ends while its details are read has the protocol the origin chose", async () => {
  // Each read answers what Marasi had when it was asked.
  let metadata = { raw: true, target: EDGE };
  const answers = [];
  const details = () => {
    const pair = { id: "other", metadata, request: { scheme: "https", raw: base64("x") }, response: null };
    return new Promise((resolve) => answers.push(() => resolve(pair)));
  };
  const { store } = setup({ routes: { "GET /traffic/other": details } });
  await store.populate();
  store.onLaunchStarted({ ID: "other", LaunchpadID: "lp1", Status: "pending" });
  const arrived = store.onRequest({ ID: "other" });
  metadata = { ...metadata, negotiated_alpn: "h2" };
  const ended = store.onLaunchFinished({ ID: "other", LaunchpadID: "lp1", Status: "completed" });
  await new Promise((resolve) => setImmediate(resolve));
  for (const answer of answers) answer();
  await Promise.all([arrived, ended]);
  assert.equal(get(store).detailsById.other.Metadata.negotiated_alpn, "h2");
});
