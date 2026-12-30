// Settings → Limits' store over a fake service client.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { createMachineSettingsStore } from "./createMachineSettingsStore.js";
import { followConnection } from "./createRigTrustStore.js";

const snapshot = (body_threshold) => ({
  configured: { body_threshold },
  effective: { body_threshold: body_threshold || 64 },
  defaults: { body_threshold: 64 },
});
const ROUTE = "/service/settings";

function setup(routes) {
  const client = fakeServiceClient(routes);
  return { client, store: createMachineSettingsStore(client) };
}
const shown = (store) => get(store).settings?.effective.body_threshold;

test("saving one limit sends only that limit and shows Marasi's answer", async () => {
  const { client, store } = setup({ [`GET ${ROUTE}`]: snapshot(0), [`PUT ${ROUTE}`]: snapshot(5) });
  await store.open();
  assert.equal(shown(store), 64);
  await store.save("body_threshold", 5);
  assert.equal(shown(store), 5);
  assert.deepEqual(client.calls.at(-1).body, { body_threshold: 5 });
});

test("an event that overtakes a read or a save wins over its older answer", async () => {
  const answers = [];
  const wait = () => new Promise((resolve) => answers.push(resolve));
  const { store } = setup({ [`GET ${ROUTE}`]: wait, [`PUT ${ROUTE}`]: wait });
  for (const start of [() => store.load(), () => store.save("body_threshold", 5)]) {
    const under = start();
    store.onUpdated(snapshot(9));
    answers.pop()(snapshot(5));
    await under;
    assert.equal(shown(store), 9);
  }
});

test("a refused save rejects with Marasi's reason and keeps the limit", async () => {
  const refusal = { status: 400, body: { error: "invalid_settings", message: "too small" } };
  const { store } = setup({ [`GET ${ROUTE}`]: snapshot(0), [`PUT ${ROUTE}`]: refusal });
  await store.load();
  await assert.rejects(store.save("body_threshold", 5), { code: "invalid_settings" });
  assert.equal(shown(store), 64);
});

test("a Marasi without the route is unsupported, any other failure an error", async () => {
  const missing = setup({});
  await missing.store.load();
  assert.equal(get(missing.store).status, "unsupported");
  const failing = setup({ [`GET ${ROUTE}`]: { status: 500, body: { error: "boom" } } });
  await failing.store.load();
  assert.equal(get(failing.store).status, "error");
});

test("a connection switch forgets the limits, and reads the new service's only while Limits is open", async () => {
  const { client, store } = setup({ [`GET ${ROUTE}`]: snapshot(0) });
  const connection = (id, session, phase) => ({ connection: { id }, session, phase });
  const conn = writable(connection("local", 1, "connected"));
  const stop = followConnection(conn, store);
  await store.open();
  conn.set(connection("remote", 2, "connecting"));
  assert.deepEqual(get(store), { status: "loading", settings: null });
  conn.set(connection("remote", 2, "connected"));
  assert.equal(client.calls.length, 2);
  store.close();
  conn.set(connection("local", 3, "connected"));
  assert.equal(client.calls.length, 2);
  stop();
});
