// The Launchpad's advanced sending at its main seam: the real store over
// the real API mapping and a fake service client. Checks what goes to the
// control API and what a draft holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { createLaunchpadApi } from "./launchpadApi.js";
import { advancedShown, createLaunchpadStore, isDraftDirty, needsMarasiUpdate, sendOf, sendProblemOf } from "./createLaunchpadStore.js";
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
  assert.deepEqual(sendOf(get(store), "lp3"), { target: "one.test:1", sni: "front.test" });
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
