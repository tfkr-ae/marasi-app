// The Launchpad's advanced sending at its main seam: the real store over
// the real API mapping and a fake service client. Checks what goes to the
// control API and what a draft holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { createLaunchpadApi } from "./launchpadApi.js";
import { advancedShown, createLaunchpadStore, isDraftDirty, needsMarasiUpdate, pendingLaunchOf, sendOf, sendProblemOf, unsavedDraftCount, viewOf } from "./createLaunchpadStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const b64 = (text) => Buffer.from(text, "utf8").toString("base64");
const rawOf = (id) => `GET /${id} HTTP/1.1\r\nHost: ${id}.test\r\n\r\n`;

// Launchpads lp1 (a, b) and lp2 (x) on a Marasi with launch connections.
function setup({ advanced = true, routes = {} } = {}) {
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
  const advancedStore = writable(advanced);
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

test("each launchpad keeps its own settings, through switches, other entries and its launches", async () => {
  const { store } = setup();
  await store.populate();
  store.setTarget("lp1", "one.test:1");
  await store.selectLaunchpad("lp2");
  assert.equal(sendOf(get(store), "lp2").target, "");
  store.setTarget("lp2", "two.test:2");
  await store.selectLaunchpad("lp1");
  await store.selectEntry("lp1", "a");
  assert.equal(sendOf(get(store), "lp1").target, "one.test:1");
  await store.launch("lp1");
  await store.onRequest({ ID: "launched-1", Raw: rawOf("a") });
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

test("a raw launch of an unedited entry sends its stored bytes, also ones that aren't UTF-8", async () => {
  const stored = Buffer.concat([Buffer.from("POST / HTTP/1.1\r\nHost: b.test\r\n\r\n"), Buffer.from([0xad, 0x9c, 0xf5, 0x00])]).toString("base64");
  const { store, launched } = setup({ routes: { "GET /traffic/b": answered("b", stored) } });
  await store.populate();
  store.setView("lp1", "raw");
  await store.launch("lp1");
  assert.deepEqual(launched(), [{ raw: stored, mode: "raw", target: targetB }]);
  // Typed back to what it was, it is the entry's request again.
  const { raw } = get(store).draftsByLaunchpad.lp1;
  store.updateDraft("lp1", raw + "x");
  store.updateDraft("lp1", raw);
  await store.launch("lp1");
  assert.equal(launched()[1].raw, stored);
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
