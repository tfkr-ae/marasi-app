// The Launchpad's advanced sending at its main seam: the real store over
// the real API mapping and a fake service client. Checks what goes to the
// control API and what a draft holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { derived, get, writable } from "svelte/store";
import { createLaunchpadApi } from "./launchpadApi.js";
import { advancedShown, createLaunchpadStore, isDraftDirty, needsMarasiUpdate, pendingLaunchOf, sendOf, sendProblemOf, unsavedDraftCount, viewOf } from "./createLaunchpadStore.js";
import { createWorkspaceLayout } from "./createWorkspaceLayout.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const b64 = (text) => Buffer.from(text, "utf8").toString("base64");
const rawOf = (id) => `GET /${id} HTTP/1.1\r\nHost: ${id}.test\r\n\r\n`;

// Launchpads lp1 (a, b) and lp2 (x) on a Marasi with launch connections.
function setup({ advanced = true, routes = {}, advancedStore = writable(advanced) } = {}) {
  const lists = { lp1: ["a", "b"], lp2: ["x"] };
  let launches = 0;
  const base = {
    "GET /launchpad": () => ({ items: Object.keys(lists).map((id) => ({ id, name: id, entry_count: lists[id].length })) }),
    "GET /launch": { items: [] },
    "GET /launch/connection": { items: [] },
    "POST /launchpad": { id: "lp3" },
    "POST /launchpad/lp1/move": (_, { request_ids: ids, target_launchpad_id: target }) => {
      lists.lp1 = lists.lp1.filter((id) => !ids.includes(id));
      lists[target].push(...ids);
      return { request_ids: ids };
    },
  };
  for (const id of ["lp1", "lp2"]) {
    base[`GET /launchpad/${id}`] = () => ({ items: lists[id].map((entry, i) => ({ id: entry, number: i + 1, status_code: 200 })) });
    base[`POST /launchpad/${id}/launch`] = () => ({ launch_id: `launched-${++launches}`, status: "pending" });
  }
  for (const id of ["a", "b", "x"]) {
    base[`GET /traffic/${id}`] = { id, request: { raw: b64(rawOf(id)) }, response: { status_code: 200, raw: "" } };
  }
  const client = fakeServiceClient({ ...base, ...routes });
  const store = createLaunchpadStore(createLaunchpadApi(client), { advanced: advancedStore });
  const launched = () => client.calls.filter((call) => call.path.endsWith("/launch") && call.method === "POST").map((call) => call.body);
  return { store, client, launched, advancedStore };
}

const RAW_B = b64(rawOf("b"));

test("with Advanced off, a launch is the plain one, whatever the draft's settings hold", async () => {
  const { store, launched } = setup({ advanced: false });
  await store.populate();
  store.setTarget("lp1", "10.0.0.5:9001");
  store.setSend("lp1", { sni: "front.test" });
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: RAW_B, scheme: "https" }]);
  assert.equal(sendProblemOf(get(store), "lp1"), null);
});

test("with Advanced on and nothing set, a launch is still the plain one", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setUseHttps("lp1", false);
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: RAW_B, scheme: "http" }]);
});

test("a typed target and SNI are sent, with TLS from the HTTPS switch", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setTarget("lp1", "10.0.0.5:9443");
  store.setSend("lp1", { sni: "front.test" });
  await store.launch("lp1");
  store.setUseHttps("lp1", false);
  await store.launch("lp1");
  assert.deepEqual(launched(), [
    { raw: RAW_B, target: { host: "10.0.0.5", port: 9443, tls: true, sni: "front.test" } },
    { raw: RAW_B, target: { host: "10.0.0.5", port: 9443, tls: false } },
  ]);
});

test("an SNI without a target goes to the Host as edited", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.updateDraft("lp1", "GET / HTTP/2\n:authority: edge.test:8443\n\n");
  store.setSend("lp1", { sni: "front.test" });
  await store.launch("lp1");
  assert.deepEqual(launched()[0].target, { host: "edge.test", port: 8443, tls: true, sni: "front.test" });
});

test("a pasted URL fills in the host and port, and sets HTTPS in the same change", async () => {
  const { store } = setup();
  await store.populate();
  assert.equal(store.setTarget("lp1", "http://a.test:8080/login?x=1"), "a.test:8080");
  assert.equal(sendOf(get(store), "lp1").target, "a.test:8080");
  assert.equal(get(store).draftsByLaunchpad.lp1.useHttps, false);
  assert.equal(store.setTarget("lp1", "https://[::1]/"), "[::1]");
  assert.equal(get(store).draftsByLaunchpad.lp1.useHttps, true);
  store.setUseHttps("lp1", false);
  assert.equal(store.setTarget("lp1", "b.test:1"), "b.test:1");
  assert.equal(get(store).draftsByLaunchpad.lp1.useHttps, false, "a host and port say nothing of TLS");
});

test("a target that can't be read is a problem, and is never launched", async () => {
  const { store, launched, advancedStore } = setup();
  await store.populate();
  store.setTarget("lp1", "not a host");
  assert.deepEqual(sendProblemOf(get(store), "lp1"), { field: "target", text: "Not a host:port" });
  await assert.rejects(store.launch("lp1"), /Not a host:port/);
  assert.deepEqual(launched(), []);
  advancedStore.set(false);
  assert.equal(sendProblemOf(get(store), "lp1"), null);
});

test("settings aren't an edit of the request", async () => {
  const { store } = setup();
  await store.populate();
  store.setTarget("lp1", "10.0.0.5:9001");
  assert.equal(isDraftDirty(get(store), "lp1"), false);
});

test("each launchpad keeps its own settings, through switches and its launches", async () => {
  const { store } = setup();
  await store.populate();
  store.setTarget("lp1", "one.test:1");
  await store.selectLaunchpad("lp2");
  assert.equal(sendOf(get(store), "lp2").target, "");
  store.setTarget("lp2", "two.test:2");
  await store.selectLaunchpad("lp1");
  assert.equal(sendOf(get(store), "lp1").target, "one.test:1");
  await store.launch("lp1");
  await store.onRequest({ ID: "launched-1", Raw: rawOf("b") });
  assert.equal(get(store).selectedEntryByLaunchpad.lp1, "launched-1");
  assert.equal(sendOf(get(store), "lp1").target, "one.test:1");
  assert.equal(sendOf(get(store), "lp2").target, "two.test:2");
});

test("a move takes the settings along with the draft", async () => {
  const { store } = setup();
  await store.populate();
  store.setTarget("lp1", "one.test:1");
  await store.moveEntries({ sourceId: "lp1", targetId: "lp2", ids: ["b"] });
  assert.equal(sendOf(get(store), "lp2").target, "one.test:1");
  assert.equal(sendOf(get(store), "lp1").target, "");
});

test("an orphaned draft keeps its settings, and Restore brings them back", async () => {
  const { store } = setup({ routes: { "GET /launchpad/lp3": { items: [] } } });
  await store.populate();
  store.updateDraft("lp1", "GET /edited HTTP/1.1\r\nHost: a.test\r\n\r\n");
  store.setTarget("lp1", "one.test:1");
  store.setSend("lp1", { sni: "front.test" });
  await store.onLaunchpadDeleted({ ID: "lp1" });
  await store.restoreOrphanedDraft("lp1");
  const { target, sni } = sendOf(get(store), "lp3");
  assert.deepEqual({ target, sni }, { target: "one.test:1", sni: "front.test" });
});

test("a project switch clears the settings and keeps Advanced", async () => {
  const { store } = setup();
  await store.populate();
  store.setTarget("lp1", "one.test:1");
  store.clear();
  await store.populate();
  assert.equal(sendOf(get(store), "lp1").target, "");
  assert.equal(advancedShown(get(store)), true);
});

test("a launch goes to the target of the press, though it is changed while the request is read again", async () => {
  const { store, client, launched } = setup();
  await store.populate();
  client.get = async (path) => {
    store.setTarget("lp1", "late.test:2");
    return path.endsWith("/joined")
      ? { raw: b64(rawOf("b")) }
      : { id: "b", request: { raw: b64(rawOf("b")) }, response: { status_code: 200 }, streamed: { request: {} } };
  };
  get(store).detailsById.b.RequestStreaming = true;
  store.setTarget("lp1", "pressed.test:1");
  await store.launch("lp1");
  assert.equal(launched()[0].target.host, "pressed.test");
});

test("Advanced follows its saved choice, and turning it over saves it", async () => {
  const { store, advancedStore } = setup({ advanced: false });
  assert.equal(get(store).advanced, false);
  store.setAdvanced(true);
  assert.equal(get(advancedStore), true);
  assert.equal(get(store).advanced, true);
  advancedStore.set(false);
  assert.equal(get(store).advanced, false);
});

// An older Marasi has no /launch/connection: GET /launch/{id} takes the
// path and refuses "connection" as an id with a 400.
for (const [what, answer] of [
  ["a route that reads it as a launch id", { status: 400, body: { error: "bad_request" } }],
  ["no route at all", { status: 404, body: null }],
]) {
  test(`a Marasi without launch connections (${what}) needs an update, and launches stay plain`, async () => {
    const { store, launched } = setup({ routes: { "GET /launch/connection": answer } });
    await store.populate();
    assert.equal(needsMarasiUpdate(get(store)), true);
    assert.equal(advancedShown(get(store)), false);
    store.setTarget("lp1", "not a host");
    assert.equal(sendProblemOf(get(store), "lp1"), null);
    await store.launch("lp1");
    assert.deepEqual(launched(), [{ raw: RAW_B, scheme: "https" }]);
  });
}

test("a check that fails for another reason says nothing about the Marasi, and is asked again on resync", async () => {
  const error = console.error;
  console.error = () => {};
  const answers = [{ status: 500, body: { error: "internal_server_error" } }, { status: 400, body: { error: "bad_request" } }];
  const { store } = setup({ routes: { "GET /launch/connection": () => answers.shift() } });
  try {
    await store.populate();
    assert.equal(needsMarasiUpdate(get(store)), false);
    assert.equal(get(store).launchpads.length, 2, "the page still loads");
    await store.resync();
    assert.equal(needsMarasiUpdate(get(store)), true);
  } finally {
    console.error = error;
  }
});

// ---- Raw launches ----

const targetB = { host: "b.test", tls: true };
const answered = (id, stored) => ({ id, request: { raw: stored }, response: { status_code: 200, raw: "" } });

test("a raw launch sends the draft's text unchanged, with a target and never a scheme", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setView("lp1", "raw");
  const text = "POST / HTTP/1.1\nHost: b.test\rContent-Length: 6\r\n\r\nmore than six";
  store.updateDraft("lp1", text);
  store.setSend("lp1", { wait: "0", alpn: "h2" });
  await store.launch("lp1");
  store.setView("lp1", "http");
  await store.launch("lp1");
  assert.deepEqual(launched(), [
    { raw: b64(text), mode: "raw", read_timeout_ms: 0, target: { ...targetB, alpn: ["h2"] } },
    { raw: b64(text), scheme: "https" },
  ]);
});

const headOf = (id) => `POST / HTTP/1.1\r\nHost: ${id}.test\r\n\r\n`;
const withTail = (id, ...tail) => Buffer.concat([Buffer.from(headOf(id)), Buffer.from(tail)]);
const BINARY = withTail("b", 0xad, 0x9c, 0xf5, 0x00).toString("base64");

test("a raw launch of an unedited entry sends its stored bytes, also ones that aren't UTF-8", async () => {
  const stored = BINARY;
  const { store, launched } = setup({ routes: { "GET /traffic/b": answered("b", stored) } });
  await store.populate();
  store.setView("lp1", "raw");
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: stored, mode: "raw", target: targetB }]);
});

test("with Advanced off, a draft set to Raw launches as a plain one, its text as today", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setView("lp1", "raw");
  store.setAdvanced(false);
  assert.equal(viewOf(get(store), "lp1"), "http");
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: RAW_B, scheme: "https" }]);
  store.setAdvanced(true);
  assert.equal(viewOf(get(store), "lp1"), "raw", "the launchpad keeps its view");
});

test("a line ending changed in Raw makes the draft unsaved for every guard, and Revert takes it back", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setView("lp1", "raw");
  const changed = rawOf("b").replace("\r\n", "\n");
  store.updateDraft("lp1", changed);
  assert.equal(isDraftDirty(get(store), "lp1"), true);
  assert.deepEqual(await store.selectEntry("lp1", "a"), { needsConfirm: true });
  assert.deepEqual(await store.removeEntries("lp1", ["b"]), { removed: 0, needsConfirm: true });
  assert.equal(unsavedDraftCount(get(store)), 1);
  store.setView("lp1", "http");
  assert.equal(isDraftDirty(get(store), "lp1"), true, "in whichever view it is read");
  store.setView("lp1", "raw");
  await store.launch("lp1");
  assert.equal(launched()[0].raw, b64(changed));
  store.revertDraft("lp1");
  assert.equal(isDraftDirty(get(store), "lp1"), false);
  assert.equal(viewOf(get(store), "lp1"), "raw");
  await store.launch("lp1");
  assert.equal(launched()[1].raw, RAW_B);
});

test("a line ending put back in Raw leaves the draft clean", async () => {
  const { store } = setup();
  await store.populate();
  store.setView("lp1", "raw");
  store.updateDraft("lp1", rawOf("b").replace("\r\n", "\n"));
  store.updateDraft("lp1", rawOf("b"));
  assert.equal(isDraftDirty(get(store), "lp1"), false);
});

test("a move over a draft whose only change is a line ending made in Raw asks first", async () => {
  const { store } = setup();
  await store.populate();
  await store.selectLaunchpad("lp2");
  store.setView("lp2", "raw");
  store.updateDraft("lp2", rawOf("x").replaceAll("\r\n", "\n"));
  assert.equal((await store.moveEntries({ sourceId: "lp1", targetId: "lp2", ids: ["b"] })).needsConfirm, true);
});

test("a line ending changed in HTTP leaves the draft clean, and still goes out in a raw launch", async () => {
  const { store, launched } = setup();
  await store.populate();
  const changed = rawOf("b").replace("\r\n", "\n");
  store.updateDraft("lp1", changed);
  assert.equal(isDraftDirty(get(store), "lp1"), false);
  store.setView("lp1", "raw");
  assert.equal(isDraftDirty(get(store), "lp1"), false, "opening Raw is no edit");
  await store.launch("lp1");
  assert.equal(launched()[0].raw, b64(changed));
});

test("what is typed while a raw launch is pending stays when its entry arrives, a line ending too", async () => {
  const { store } = setup();
  await store.populate();
  store.setView("lp1", "raw");
  await store.launch("lp1");
  const typed = rawOf("b").replace("\r\n", "\n");
  store.updateDraft("lp1", typed);
  await store.onRequest({ ID: "launched-1", Raw: rawOf("b") });
  const { raw, seededFrom } = get(store).draftsByLaunchpad.lp1;
  assert.deepEqual([raw, seededFrom], [typed, "launched-1"]);
  assert.equal(isDraftDirty(get(store), "lp1"), true);
});

test("the entry of a raw launch leaves an untouched draft clean, in Raw, ready to launch the same bytes", async () => {
  const stored = b64("A\nB\rHost: b.test\r\n\n");
  const { store, launched } = setup({ routes: { "GET /traffic/launched-1": answered("launched-1", stored) } });
  await store.populate();
  store.setView("lp1", "raw");
  store.updateDraft("lp1", "A\nB\rHost: b.test\r\n\n");
  await store.launch("lp1");
  await store.onRequest({ ID: "launched-1" });
  assert.equal(get(store).selectedEntryByLaunchpad.lp1, "launched-1");
  assert.equal(isDraftDirty(get(store), "lp1"), false);
  assert.equal(viewOf(get(store), "lp1"), "raw");
  await store.launch("lp1");
  assert.equal(launched()[1].raw, stored);
});

test("a raw launch without a target or a Host is refused before it is sent", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setView("lp1", "raw");
  store.updateDraft("lp1", "hello");
  await assert.rejects(store.launch("lp1"), /No Host to follow/);
  assert.deepEqual(launched(), []);
});

test("switching between HTTP and Raw turns Advanced on, and starts at Raw", async () => {
  const { store, advancedStore } = setup({ advanced: false });
  await store.populate();
  store.toggleRaw("lp1");
  assert.equal(get(advancedStore), true);
  assert.equal(viewOf(get(store), "lp1"), "raw");
  store.toggleRaw("lp1");
  assert.equal(viewOf(get(store), "lp1"), "http");
  store.setView("lp1", "raw");
  store.setAdvanced(false);
  store.toggleRaw("lp1");
  assert.equal(viewOf(get(store), "lp1"), "raw", "from HTTP, as it was read");
});

test("each launchpad keeps its own view, and a draft that moves takes it along", async () => {
  const { store } = setup();
  await store.populate();
  store.setView("lp1", "raw");
  await store.selectLaunchpad("lp2");
  assert.equal(viewOf(get(store), "lp2"), "http");
  await store.moveEntries({ sourceId: "lp1", targetId: "lp2", ids: ["b"] });
  assert.equal(viewOf(get(store), "lp2"), "raw");
  assert.equal(viewOf(get(store), "lp1"), "http");
});

// ---- Hex: the draft's bytes ----

const hexOf = (buffer) => Buffer.from(buffer).toString("hex");
const binaryB = { "GET /traffic/b": answered("b", BINARY) };

test("Hex is a view of the same draft, launched as Raw is", async () => {
  const { store, launched } = setup();
  await store.populate();
  assert.equal(store.setView("lp1", "hex"), null);
  assert.equal(viewOf(get(store), "lp1"), "hex");
  assert.equal(isDraftDirty(get(store), "lp1"), false, "opening it is no edit");
  await store.launch("lp1");
  const typed = "GET /z HTTP/1.1\r\nHost: b.test\r\n\r\n";
  store.updateHex("lp1", hexOf(typed));
  assert.equal(isDraftDirty(get(store), "lp1"), true);
  await store.launch("lp1");
  assert.deepEqual(launched(), [
    { raw: RAW_B, mode: "raw", target: targetB },
    { raw: b64(typed), mode: "raw", target: targetB },
  ]);
  // The other views show it.
  assert.equal(get(store).draftsByLaunchpad.lp1.raw, typed);
  assert.equal(store.setView("lp1", "http"), null);
  assert.equal(isDraftDirty(get(store), "lp1"), true);
  await store.launch("lp1");
  assert.deepEqual(launched()[2], { raw: b64(typed), scheme: "https" });
});

test("what was typed in HTTP or Raw is what Hex opens with, its line endings too", async () => {
  const { store, launched } = setup();
  await store.populate();
  const typed = "GET /é HTTP/1.1\nHost: b.test\r\r\n\r\n";
  store.updateDraft("lp1", typed);
  store.setView("lp1", "hex");
  await store.launch("lp1");
  assert.equal(launched()[0].raw, b64(typed));
});

test("updateHex gives the text to put in the text editor, only while text can hold the bytes", async () => {
  const { store } = setup();
  await store.populate();
  store.setView("lp1", "hex");
  assert.equal(store.updateHex("lp1", hexOf("Host: b")), "Host: b");
  assert.equal(store.updateHex("lp1", hexOf("Host: b") + "\n"), null, "only its spacing changed");
  assert.equal(store.updateHex("lp1", hexOf("Host: b") + "f"), null, "unfinished");
  assert.equal(store.updateHex("lp1", hexOf("Host: b") + "ff"), null, "not text");
  assert.equal(store.updateHex("lp1", hexOf("Host: c")), "Host: c");
});

test("unfinished or invalid hex can't be launched, or left for HTTP or Raw", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setView("lp1", "hex");
  for (const [typed, text] of [["47 4", "Unfinished hex"], ["GET /", "Not hex"]]) {
    store.updateHex("lp1", typed);
    assert.deepEqual(sendProblemOf(get(store), "lp1"), { field: "hex", text });
    await assert.rejects(store.launch("lp1"), new RegExp(text));
    assert.equal(store.setView("lp1", "raw"), text);
    assert.equal(store.setAdvanced(false), text);
    assert.equal(viewOf(get(store), "lp1"), "hex");
    assert.equal(isDraftDirty(get(store), "lp1"), true);
  }
  assert.deepEqual(launched(), []);
});

// By decoding and encoding again: U+FFFD itself is text, a byte order mark is lost.
for (const [what, bytes, isText] of [
  ["a byte that isn't UTF-8", withTail("b", 0xff), false],
  ["a leading byte order mark", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), withTail("b")]), false],
  ["U+FFFD, written out", withTail("b", 0xef, 0xbf, 0xbd), true],
  ["a zero byte", withTail("b", 0), true],
]) {
  test(`bytes with ${what} ${isText ? "can be read as text" : "keep the draft in Hex, and Advanced on"}`, async () => {
    const { store, launched, advancedStore } = setup();
    await store.populate();
    store.setView("lp1", "hex");
    store.updateHex("lp1", hexOf(bytes));
    const refused = isText ? null : "Not text, so only Hex";
    for (const view of ["http", "raw"]) {
      assert.equal(store.setView("lp1", view), refused);
      assert.equal(viewOf(get(store), "lp1"), isText ? view : "hex");
      store.setView("lp1", "hex");
    }
    await store.launch("lp1");
    assert.equal(launched()[0].raw, bytes.toString("base64"));
    assert.equal(store.setAdvanced(false), refused);
    assert.equal(get(advancedStore), !isText);
  });
}

test("the launch follows the Host as written in Hex, also beside bytes that aren't text", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setView("lp1", "hex");
  store.updateHex("lp1", hexOf(withTail("other", 0xff)));
  await store.launch("lp1");
  assert.equal(launched()[0].target.host, "other.test");
});

for (const [what, stored] of [
  ["bytes that aren't UTF-8", BINARY],
  ["a leading byte order mark", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), withTail("b")]).toString("base64")],
]) {
  test(`with Advanced on, an entry with ${what} opens in Hex and stays there`, async () => {
    const { store, launched } = setup({ routes: { "GET /traffic/b": answered("b", stored) } });
    await store.populate();
    assert.equal(viewOf(get(store), "lp1"), "hex");
    assert.equal(isDraftDirty(get(store), "lp1"), false);
    assert.equal(store.setView("lp1", "http"), "Not text, so only Hex");
    assert.equal(store.toggleRaw("lp1"), "Not text, so only Hex");
    await store.launch("lp1");
    // One byte changed, and put back.
    const hex = Buffer.from(stored, "base64").toString("hex");
    store.updateHex("lp1", hex.replace("62", "63"));
    assert.equal(isDraftDirty(get(store), "lp1"), true);
    await store.launch("lp1");
    store.updateHex("lp1", hex);
    assert.equal(isDraftDirty(get(store), "lp1"), false);
    assert.deepEqual(launched().map(({ raw }) => raw), [stored, Buffer.from(hex.replace("62", "63"), "hex").toString("base64")]);
  });
}

test("Advanced turned on opens such an entry in Hex, unless its text was edited", async () => {
  const { store, launched, advancedStore } = setup({ advanced: false, routes: binaryB });
  await store.populate();
  assert.equal(viewOf(get(store), "lp1"), "http");
  store.updateDraft("lp1", headOf("b"));
  store.setAdvanced(true);
  assert.equal(viewOf(get(store), "lp1"), "http");
  store.revertDraft("lp1");
  assert.equal(viewOf(get(store), "lp1"), "hex", "Revert brings its bytes back, in the view that can hold them");
  await store.selectEntry("lp1", "a");
  store.setAdvanced(false);
  await store.selectEntry("lp1", "b");
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: b64(headOf("b") + "\uFFFD\uFFFD\uFFFD\0"), scheme: "https" }], "as today");
  store.setAdvanced(true);
  await store.launch("lp1");
  assert.equal(launched()[1].raw, BINARY);
  assert.equal(get(advancedStore), true);
});

test("text typed back to such an entry's with Advanced on is its bytes again", async () => {
  const { store } = setup({ advanced: false, routes: binaryB });
  await store.populate();
  const { raw } = get(store).draftsByLaunchpad.lp1;
  store.updateDraft("lp1", raw + "x");
  store.setAdvanced(true);
  store.updateDraft("lp1", raw);
  assert.equal(viewOf(get(store), "lp1"), "hex");
  assert.equal(isDraftDirty(get(store), "lp1"), false);
});

test("an entry cut down to text in Hex can be read as text, and is unsaved even when the text looks the same", async () => {
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), withTail("b")]);
  const { store, launched } = setup({ routes: { "GET /traffic/b": answered("b", bom.toString("base64")) } });
  await store.populate();
  // The text editor had no text for the entry, so there is nothing to undo to.
  assert.equal(store.updateHex("lp1", hexOf(headOf("b"))), null);
  assert.equal(store.setView("lp1", "raw"), null);
  const state = get(store);
  assert.equal(state.draftsByLaunchpad.lp1.raw, state.detailsById.b.Request.Raw);
  assert.equal(isDraftDirty(state, "lp1"), true);
  await store.launch("lp1");
  assert.equal(launched()[0].raw, b64(headOf("b")));
  // An edit undone in Raw leaves it as it was cut down.
  store.updateDraft("lp1", headOf("b") + "x");
  store.updateDraft("lp1", headOf("b"));
  assert.equal(viewOf(get(store), "lp1"), "raw");
  store.setView("lp1", "http");
  assert.equal(isDraftDirty(get(store), "lp1"), true);
});

test("one byte changed in Hex makes the draft unsaved for every guard", async () => {
  const { store } = setup({ routes: binaryB });
  await store.populate();
  await store.selectLaunchpad("lp2");
  // 0xf5 and 0xf6 are both shown as U+FFFD.
  store.updateHex("lp1", hexOf(withTail("b", 0xad, 0x9c, 0xf6, 0x00)));
  assert.equal(isDraftDirty(get(store), "lp1"), true);
  assert.deepEqual(await store.selectEntry("lp1", "a"), { needsConfirm: true });
  assert.deepEqual(await store.removeEntries("lp1", ["b"]), { removed: 0, needsConfirm: true });
  assert.equal((await store.moveEntries({ sourceId: "lp2", targetId: "lp1", ids: ["x"] })).needsConfirm, true);
  assert.equal(unsavedDraftCount(get(store)), 1);
});

test("the bytes and the view are kept through another launchpad and a move, and Revert restores the entry's", async () => {
  const { store, launched } = setup({ routes: binaryB });
  await store.populate();
  const typed = withTail("b", 0xfe);
  store.updateHex("lp1", hexOf(typed));
  await store.selectLaunchpad("lp2");
  assert.equal(viewOf(get(store), "lp2"), "http");
  await store.selectLaunchpad("lp1");
  assert.equal(viewOf(get(store), "lp1"), "hex");
  await store.launch("lp1");
  await store.moveEntries({ sourceId: "lp1", targetId: "lp2", ids: ["b"] });
  assert.equal(viewOf(get(store), "lp2"), "hex");
  assert.equal(viewOf(get(store), "lp1"), "http");
  await store.launch("lp2");
  store.revertDraft("lp2");
  assert.equal(isDraftDirty(get(store), "lp2"), false);
  assert.equal(viewOf(get(store), "lp2"), "hex");
  await store.launch("lp2");
  const sent = typed.toString("base64");
  assert.deepEqual(launched().map(({ raw }) => raw), [sent, sent, BINARY]);
});

test("Revert in Hex on a text entry stays in Hex, and takes unfinished hex back", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setView("lp1", "hex");
  store.updateHex("lp1", "4");
  store.revertDraft("lp1");
  assert.equal(viewOf(get(store), "lp1"), "hex");
  await store.launch("lp1");
  assert.equal(launched()[0].raw, RAW_B);
});

test("hex typed while a launch is pending stays when its entry arrives; another raw entry shows its own bytes", async () => {
  const rawA = { ...answered("a", b64(rawOf("a"))), metadata: { raw: true, target: { host: "a.test", port: 443, tls: true } } };
  const { store, launched } = setup({ routes: { ...binaryB, "GET /traffic/a": rawA } });
  await store.populate();
  await store.launch("lp1");
  const typed = withTail("b", 0xad, 0x9c, 0xf6, 0x00);
  store.updateHex("lp1", hexOf(typed));
  await store.onRequest({ ID: "launched-1", Raw: headOf("b"), StoredBase64: BINARY });
  assert.equal(get(store).draftsByLaunchpad.lp1.seededFrom, "launched-1");
  assert.equal(isDraftDirty(get(store), "lp1"), true);
  await store.launch("lp1");
  assert.equal(launched()[1].raw, typed.toString("base64"));
  await store.selectEntry("lp1", "a", { force: true });
  assert.equal(viewOf(get(store), "lp1"), "hex");
  assert.equal(isDraftDirty(get(store), "lp1"), false);
  await store.launch("lp1");
  assert.equal(launched()[2].raw, b64(rawOf("a")));
});

test("unfinished hex typed while a launch is pending stays too", async () => {
  const { store } = setup();
  await store.populate();
  store.setView("lp1", "hex");
  await store.launch("lp1");
  store.updateHex("lp1", "47 4");
  await store.onRequest({ ID: "launched-1", Raw: rawOf("b") });
  assert.equal(sendProblemOf(get(store), "lp1").text, "Unfinished hex");
});

test("an untouched Hex draft is clean once its launch's entry arrives", async () => {
  const { store, launched } = setup({ routes: { "GET /traffic/launched-1": answered("launched-1", BINARY) } });
  await store.populate();
  store.setView("lp1", "hex");
  store.updateHex("lp1", hexOf(Buffer.from(BINARY, "base64")));
  await store.launch("lp1");
  await store.onRequest({ ID: "launched-1" });
  assert.equal(get(store).selectedEntryByLaunchpad.lp1, "launched-1");
  assert.equal(isDraftDirty(get(store), "lp1"), false);
  assert.equal(viewOf(get(store), "lp1"), "hex");
  await store.launch("lp1");
  assert.equal(launched()[1].raw, BINARY);
});

test("Advanced stays on for another launchpad's unsaved bytes, and names it", async () => {
  const { store, launched } = setup({ routes: binaryB });
  await store.populate();
  await store.selectLaunchpad("lp2");
  assert.equal(store.setAdvanced(false), null, "unedited ones are read again from their entry");
  store.setAdvanced(true);
  store.updateHex("lp1", hexOf(withTail("b", 0xff)));
  assert.equal(store.setAdvanced(false), '"lp1" has bytes that aren\'t text');
  assert.equal(get(store).advanced, true);
  assert.deepEqual(launched(), []);
});

test("Hex text can hold is a plain draft with Advanced off, edited there or not", async () => {
  const { store, launched } = setup();
  await store.populate();
  store.setView("lp1", "hex");
  const typed = headOf("b");
  store.updateHex("lp1", hexOf(typed));
  assert.equal(store.setAdvanced(false), null);
  await store.launch("lp1");
  store.updateDraft("lp1", typed + "more");
  store.setAdvanced(true);
  assert.equal(viewOf(get(store), "lp1"), "raw");
  await store.launch("lp1");
  assert.deepEqual(launched().map(({ raw, mode }) => [raw, mode]), [[b64(typed), undefined], [b64(typed + "more"), "raw"]]);
});

test("an orphaned draft keeps bytes that aren't text, and Restore brings them back with Advanced on", async () => {
  const { store, launched } = setup({ routes: { ...binaryB, "GET /launchpad/lp3": { items: [] }, "POST /launchpad/lp3/launch": { launch_id: "l", status: "pending" } } });
  await store.populate();
  const typed = withTail("b", 0xfe);
  store.updateHex("lp1", hexOf(typed));
  await store.onLaunchpadDeleted({ ID: "lp1" });
  assert.equal(store.setAdvanced(false), null);
  await store.restoreOrphanedDraft("lp1");
  assert.equal(viewOf(get(store), "lp3"), "hex");
  assert.equal(isDraftDirty(get(store), "lp3"), true);
  await store.launch("lp3");
  assert.equal(launched()[0].raw, typed.toString("base64"));
});

test("a Marasi that turns out too old never launches something else than the bytes", async () => {
  let old = false;
  const { store, launched } = setup({ routes: { ...binaryB, "GET /launch/connection": () => (old ? { status: 404, body: null } : { items: [] }) } });
  await store.populate();
  store.updateHex("lp1", hexOf(withTail("b", 0xfe)));
  old = true;
  await store.resync();
  assert.equal(needsMarasiUpdate(get(store)), true);
  assert.equal(sendProblemOf(get(store), "lp1").text, "Not text, so only Hex");
  await assert.rejects(store.launch("lp1"));
  assert.deepEqual(launched(), []);
});

// ---- The launch whose response shows ----

test("a launch that starts and ends before anything is drawn is still the launchpad's latest", async () => {
  const { store } = setup();
  await store.populate();
  assert.equal(get(store).latestLaunchByLaunchpad.lp1, undefined);
  const launch = (Status) => ({ ID: "launched-1", LaunchpadID: "lp1", Status });
  store.onLaunchStarted(launch("pending"));
  store.onLaunchFinished(launch("completed"));
  assert.equal(pendingLaunchOf(get(store), "lp1"), null);
  assert.equal(get(store).latestLaunchByLaunchpad.lp1, "launched-1");
  // The answer to Launch comes last, and changes nothing.
  await store.launch("lp1");
  assert.equal(pendingLaunchOf(get(store), "lp1"), null);
  assert.equal(get(store).latestLaunchByLaunchpad.lp1, "launched-1");
  assert.equal(get(store).latestLaunchByLaunchpad.lp2, undefined);
});

test("a launch's end, or a pending one Marasi forgot, doesn't change which launch is the latest", async () => {
  const { store } = setup();
  await store.populate();
  const launch = (ID, Status) => ({ ID, LaunchpadID: "lp1", Status });
  store.onLaunchStarted(launch("one", "pending"));
  store.onLaunchStarted(launch("two", "pending"));
  store.onLaunchFinished(launch("one", "completed"));
  assert.equal(get(store).latestLaunchByLaunchpad.lp1, "two");
  await store.populate();
  assert.equal(get(store).launchesById.two, undefined);
  assert.equal(get(store).latestLaunchByLaunchpad.lp1, "two");
});

test("resetting the workspace layout keeps Advanced on while a draft's bytes aren't text", async () => {
  const saved = [];
  const layout = createWorkspaceLayout({ get: async () => ({ launchpad_dock: { advanced: true } }), save: async (_, fields) => saved.push(fields), reset: async () => {} }, { delay: 1 });
  await layout.read();
  const area = layout.areas.launchpad_dock;
  const advancedStore = { subscribe: derived(area, ($area) => $area.advanced).subscribe, set: (on) => area.set({ advanced: on }) };
  const { store, launched } = setup({ advancedStore });
  await store.populate();
  store.setView("lp1", "hex");
  store.updateHex("lp1", "ff 00");
  store.setTarget("lp1", "10.0.0.5:9001");
  await layout.reset();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(viewOf(get(store), "lp1"), "hex");
  assert.equal(get(area).advanced, true);
  assert.equal(get(layout.isDefault), false, "it can be reset again");
  assert.equal(saved.at(-1)?.advanced, true, "and is so after a restart");
  await store.launch("lp1");
  assert.equal(launched()[0].raw, "/wA=");
  store.revertDraft("lp1");
  await layout.reset();
  assert.equal(advancedShown(get(store)), false);
  assert.equal(get(layout.isDefault), true);
});
