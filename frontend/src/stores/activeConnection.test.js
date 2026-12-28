import { test } from "node:test";
import assert from "node:assert/strict";
import { instanceOf } from "./activeConnection.js";
import { initialConnection, reduce } from "./createConnectionStore.js";

test("a reconnect stays on the instance and returns to its project; a switch or another project doesn't", () => {
  const connected = { ...initialConnection(), connection: { id: "a", url: "http://a", kind: "remote" }, phase: "connected", project: "/p/one", runId: "1", loaded: true };
  const { where } = instanceOf(connected);
  const dropped = reduce(connected, { type: "STREAM_DROPPED" }).state;
  assert.deepEqual(instanceOf(dropped), { where, returning: true });
  const back = (status) => instanceOf(reduce({ ...dropped, trying: true }, { type: "RECONNECTED", status }).state);
  assert.deepEqual(back({ project: "/p/one", run_id: "1" }), { where, returning: false });
  // A restart is on its way back until the load is agreed to.
  assert.deepEqual(back({ project: "/p/one", run_id: "2" }), { where, returning: true });
  assert.deepEqual(back({ project: "/p/two", run_id: "1" }), { where, returning: false });
  assert.notEqual(instanceOf({ ...connected, connection: { id: "b", url: "http://a" } }).where, where);
});
