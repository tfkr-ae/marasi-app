// Machine-local rig and Checkpoint script approvals, as Settings → Rigging
// shows them: read and revoked through createRigTrustApi over a fake service
// client and kept by createRigTrustStore.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { createRigTrustApi } from "./rigTrustApi.js";
import { createRigTrustStore, followConnection } from "./createRigTrustStore.js";

const PKG_OLD = "a".repeat(64);
const PKG_NEW = "b".repeat(64);
const CP_DIGEST = "c".repeat(64);

const listBody = () => ({
  packages: [
    {
      digest: PKG_OLD,
      package_id: "tfkr/older",
      granted_permissions: ["hooks:read"],
      approved_at: "2026-12-28T10:00:00Z",
    },
    {
      digest: PKG_NEW,
      package_id: "tfkr/newer",
      granted_permissions: ["hooks:read", "network"],
      approved_at: "2026-12-30T12:00:00Z",
    },
  ],
  checkpoint_scripts: [
    {
      digest: CP_DIGEST,
      approved_at: "2026-12-29T15:30:00Z",
    },
  ],
});

function setup(routes = { "GET /rigs/trust": listBody() }) {
  const client = fakeServiceClient(routes);
  const store = createRigTrustStore(createRigTrustApi(client));
  return { client, store };
}

const writes = (client) => client.calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.path]);

test("load lists approved packages and Checkpoint scripts newest first", async () => {
  const { store } = setup();
  assert.equal(get(store).loaded, false);
  await store.load();
  const state = get(store);
  assert.equal(state.loaded, true);
  assert.equal(state.failed, false);
  assert.deepEqual(
    state.packages.map((p) => [p.packageId, p.digest, p.permissions]),
    [
      ["tfkr/newer", PKG_NEW, ["hooks:read", "network"]],
      ["tfkr/older", PKG_OLD, ["hooks:read"]],
    ],
  );
  assert.deepEqual(state.checkpointScripts, [{ digest: CP_DIGEST, approvedAt: "2026-12-29T15:30:00Z" }]);
});

test("revoke sends DELETE /rigs/trust/{digest}, tracks revoking while in flight, and removes the entry", async () => {
  let finish;
  const { client, store } = setup({
    "GET /rigs/trust": listBody(),
    [`DELETE /rigs/trust/${PKG_NEW}`]: () => new Promise((resolve) => (finish = resolve)),
    [`DELETE /rigs/trust/${CP_DIGEST}`]: { digest: CP_DIGEST },
  });
  await store.load();
  const pending = store.revoke(PKG_NEW);
  assert.equal(get(store).revoking[PKG_NEW], true);
  finish({ digest: PKG_NEW });
  await pending;
  assert.equal(get(store).revoking[PKG_NEW], undefined);
  assert.deepEqual(get(store).packages.map((p) => p.digest), [PKG_OLD]);

  await store.revoke(CP_DIGEST);
  assert.deepEqual(get(store).checkpointScripts, []);
  assert.deepEqual(writes(client), [
    ["DELETE", `/rigs/trust/${PKG_NEW}`],
    ["DELETE", `/rigs/trust/${CP_DIGEST}`],
  ]);
});

test("revoke on 404 not_found reloads the list while open and clears revoking", async () => {
  let reads = 0;
  const { store } = setup({
    "GET /rigs/trust": () => (reads++, reads === 1 ? listBody() : { packages: [], checkpoint_scripts: [] }),
    [`DELETE /rigs/trust/${PKG_OLD}`]: { status: 404, body: { error: "not_found" } },
  });
  await store.open();
  await assert.rejects(store.revoke(PKG_OLD), { code: "not_found" });
  assert.equal(reads, 2);
  assert.equal(get(store).revoking[PKG_OLD], undefined);
  assert.deepEqual(get(store).packages, []);
});

test("clear forgets the last service's approvals and drops a read it superseded", async () => {
  let answer;
  const { store } = setup({ "GET /rigs/trust": () => new Promise((resolve) => (answer = resolve)) });
  const reading = store.load();
  store.clear();
  answer(listBody());
  await reading;
  assert.deepEqual(get(store), { loaded: false, failed: false, revoking: {}, packages: [], checkpointScripts: [] });
});

test("a read that fails marks the list failed until one succeeds", async () => {
  let ok = false;
  const { store } = setup({ "GET /rigs/trust": () => (ok ? listBody() : { status: 500, body: { error: "boom" } }) });
  await assert.rejects(store.open());
  assert.equal(get(store).failed, true);
  ok = true;
  await store.open();
  assert.equal(get(store).failed, false);
  assert.equal(get(store).loaded, true);
});

const connection = (id, session, phase) => ({ connection: { id }, session, phase });

test("followConnection clears on switch and reads again on connected only while open", async () => {
  let reads = 0;
  const { store } = setup({ "GET /rigs/trust": () => (reads++, listBody()) });
  const conn = writable(connection("local", 1, "connected"));
  const stop = followConnection(conn, store);
  await store.open();
  assert.equal(reads, 1);

  conn.set(connection("remote", 2, "connecting"));
  assert.equal(get(store).loaded, false);
  conn.set(connection("remote", 2, "connected"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(reads, 2);
  assert.equal(get(store).loaded, true);

  store.close();
  conn.set(connection("local", 3, "connecting"));
  conn.set(connection("local", 3, "connected"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(reads, 2);
  assert.equal(get(store).loaded, false);
  stop();
});
