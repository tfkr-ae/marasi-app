// This machine's global scope rules, as Settings › Scope shows them: read
// from the service through createScopeApi (over a fake service client) and
// kept by createGlobalScopeStore.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { createScopeApi } from "./scopeApi.js";
import { createGlobalScopeStore, followConnection } from "./createGlobalScopeStore.js";

const BUILT = "6f1c0000-0000-4000-8000-000000000001";
const MINE = "77aa0000-0000-4000-8000-000000000002";

const globalBody = (fields) => ({ scheme: "", host: "", port: "", path: "", enabled: true, note: "", builtin: false, ...fields });

const listBody = () => ({
  items: [
    globalBody({ id: MINE, action: "include", host: "partner\\.test", note: "the partner", enabled: false }),
    globalBody({ id: BUILT, action: "exclude", host: ".*\\.gstatic\\.com", builtin: true }),
  ],
});

function setup(routes = { "GET /scope/globals": listBody() }) {
  const client = fakeServiceClient(routes);
  const store = createGlobalScopeStore(createScopeApi(client));
  return { client, store };
}

const rows = (store) => get(store).rules;
const row = (store, id) => rows(store).find((r) => r.id === id);
const writes = (client) => client.calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.path, c.body]);
const draft = (fields) => ({ action: "include", scheme: "", host: "", port: "", path: "", note: "", ...fields });

test("load lists this machine's globals by readable pattern, each labelled Built-in or Global, with its own on/off", async () => {
  const { store } = setup();
  assert.equal(get(store).loaded, false);
  await store.load();
  assert.equal(get(store).loaded, true);
  assert.deepEqual(
    rows(store).map((r) => [r.id, r.pattern.text, r.action, r.ownerLabel, r.enabled, r.note]),
    [
      [BUILT, "*.gstatic.com", "exclude", "Built-in", true, ""],
      [MINE, "partner.test", "include", "Global", false, "the partner"],
    ],
  );
});

test("scope.globals.updated replaces the list from its body, without reading it", async () => {
  const { client, store } = setup();
  await store.load();
  store.onUpdated({ items: [globalBody({ id: MINE, action: "exclude", host: "partner\\.test", enabled: true })] });
  assert.deepEqual(rows(store).map((r) => [r.id, r.action, r.enabled, r.ownerLabel]), [[MINE, "exclude", true, "Global"]]);
  assert.equal(client.calls.length, 1);
});

test("a new global is added with its action, patterns and note, and shows at once, once", async () => {
  const NEW = "a1b20000-0000-4000-8000-000000000003";
  const added = globalBody({ id: NEW, action: "exclude", host: "cdn\\.acme\\.test", note: "noise" });
  const { client, store } = setup({ "GET /scope/globals": listBody(), "POST /scope/globals": added });
  await store.load();
  const created = await store.saveRule(null, draft({ action: "exclude", host: "cdn\\.acme\\.test", note: "noise" }));
  assert.equal(created.id, NEW);
  assert.equal(created.action, "exclude");
  assert.equal(created.host, "cdn\\.acme\\.test");
  assert.equal(created.ownerLabel, "Global");
  assert.equal(created.pattern.text, "cdn.acme.test");
  assert.deepEqual(writes(client), [["POST", "/scope/globals", { action: "exclude", scheme: "", host: "cdn\\.acme\\.test", port: "", path: "", note: "noise" }]]);
  assert.deepEqual([row(store, NEW).pattern.text, row(store, NEW).ownerLabel, row(store, NEW).enabled], ["cdn.acme.test", "Global", true]);
  // The service's scope.globals.updated arrives before its answer.
  store.onUpdated({ items: [...listBody().items, added] });
  await store.saveRule(null, draft({ action: "exclude", host: "cdn\\.acme\\.test", note: "noise" }));
  assert.equal(rows(store).filter((r) => r.id === NEW).length, 1);
});

test("editing a global sends its patterns, note and action to it, never its on/off", async () => {
  const edited = globalBody({ id: MINE, action: "exclude", host: "partner\\.test", path: "/admin", enabled: false });
  const { client, store } = setup({ "GET /scope/globals": listBody(), [`POST /scope/globals/${MINE}`]: edited });
  await store.load();
  const updated = await store.saveRule(row(store, MINE), draft({ action: "exclude", host: "partner\\.test", path: "/admin" }));
  assert.equal(updated.id, MINE);
  assert.equal(updated.action, "exclude");
  assert.equal(updated.pattern.text, "partner.test/admin");
  assert.deepEqual(writes(client), [["POST", `/scope/globals/${MINE}`, { action: "exclude", scheme: "", host: "partner\\.test", port: "", path: "/admin", note: "" }]]);
  assert.deepEqual([row(store, MINE).action, row(store, MINE).pattern.text, row(store, MINE).enabled], ["exclude", "partner.test/admin", false]);
});

test("a global's own on/off sends only enabled and shows the answer", async () => {
  const { client, store } = setup({ "GET /scope/globals": listBody(), [`POST /scope/globals/${BUILT}`]: { ...listBody().items[1], enabled: false } });
  await store.load();
  await store.setRuleEnabled(BUILT, false);
  assert.deepEqual(writes(client), [["POST", `/scope/globals/${BUILT}`, { enabled: false }]]);
  assert.equal(row(store, BUILT).enabled, false);
});

test("deleting a global removes it at once", async () => {
  const { client, store } = setup({ "GET /scope/globals": listBody(), [`DELETE /scope/globals/${MINE}`]: listBody().items[0] });
  await store.load();
  await store.deleteRule(row(store, MINE));
  assert.deepEqual(writes(client), [["DELETE", `/scope/globals/${MINE}`, undefined]]);
  assert.deepEqual(rows(store).map((r) => r.id), [BUILT]);
});

test("Reset built-ins asks the service with no body and shows every global it answers", async () => {
  const restored = { items: [...listBody().items, globalBody({ id: "0b0e0000-0000-4000-8000-000000000004", action: "exclude", host: ".*\\.googleapis\\.com", builtin: true })] };
  const { client, store } = setup({ "POST /scope/globals/reset": restored });
  await store.resetBuiltins();
  assert.deepEqual(writes(client), [["POST", "/scope/globals/reset", undefined]]);
  assert.deepEqual(rows(store).map((r) => [r.pattern.text, r.ownerLabel]), [
    ["*.googleapis.com", "Built-in"],
    ["*.gstatic.com", "Built-in"],
    ["partner.test", "Global"],
  ]);
});

test("a save, toggle or delete refused because the global is gone reads the list again", async () => {
  let reads = 0;
  const gone = { status: 404, body: { error: "global_scope_rule_not_found" } };
  const { store } = setup({
    "GET /scope/globals": () => (reads++, listBody()),
    [`POST /scope/globals/${MINE}`]: gone,
    [`DELETE /scope/globals/${MINE}`]: gone,
  });
  await store.load();
  await assert.rejects(store.saveRule(row(store, MINE), draft({ host: "a" })), { code: "global_scope_rule_not_found" });
  await assert.rejects(store.setRuleEnabled(MINE, true), { code: "global_scope_rule_not_found" });
  await assert.rejects(store.deleteRule(row(store, MINE)), { code: "global_scope_rule_not_found" });
  assert.equal(reads, 4);
});

test("scope.globals.updated before the section opens still shows its list", () => {
  const { store } = setup();
  store.onUpdated(listBody());
  assert.equal(get(store).loaded, true);
  assert.deepEqual(rows(store).map((r) => r.id), [BUILT, MINE]);
});

test("clear forgets the last service's globals and drops a read it superseded", async () => {
  let answer;
  const { store } = setup({ "GET /scope/globals": () => new Promise((resolve) => (answer = resolve)) });
  const reading = store.load();
  store.clear();
  answer(listBody());
  await reading;
  assert.deepEqual(get(store), { loaded: false, failed: false, rules: [] });
});

test("a read that fails marks the list failed until one succeeds", async () => {
  let ok = false;
  const { store } = setup({ "GET /scope/globals": () => (ok ? listBody() : { status: 500, body: { error: "boom" } }) });
  await assert.rejects(store.open());
  assert.equal(get(store).failed, true);
  ok = true;
  await store.open();
  assert.equal(get(store).failed, false);
  assert.equal(get(store).loaded, true);
});

// A connection store as followConnection reads it: the connection, its
// session and its phase.
const connection = (id, session, phase) => ({ connection: { id }, session, phase });

test("a connection switch clears the globals, and a connected session reads them again while Settings › Scope is open", async () => {
  let reads = 0;
  const { store } = setup({ "GET /scope/globals": () => (reads++, listBody()) });
  const conn = writable(connection("local", 1, "connected"));
  const stop = followConnection(conn, store);
  await store.open();
  assert.equal(reads, 1);
  conn.set(connection("remote", 2, "connecting"));
  assert.deepEqual(get(store), { loaded: false, failed: false, rules: [] });
  conn.set(connection("remote", 2, "connected"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(reads, 2);
  assert.equal(get(store).loaded, true);
  stop();
});

test("with Settings › Scope closed, a switch clears the globals and reads nothing", async () => {
  let reads = 0;
  const { store } = setup({ "GET /scope/globals": () => (reads++, listBody()) });
  const conn = writable(connection("local", 1, "connected"));
  const stop = followConnection(conn, store);
  await store.open();
  store.close();
  conn.set(connection("remote", 2, "connecting"));
  conn.set(connection("remote", 2, "connected"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(reads, 1);
  assert.equal(get(store).loaded, false);
  stop();
});
