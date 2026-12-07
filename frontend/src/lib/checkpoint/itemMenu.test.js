import { test } from "node:test";
import assert from "node:assert/strict";
import { checkpointMenuFor } from "./itemMenu.js";

const ids = (items) => items.map((item) => (item === "sep" ? item : item.id));

test("a held request offers Forward, Forward + intercept response, Drop and Revert edit", () => {
  const items = checkpointMenuFor({ ID: 1, Type: "request" });
  assert.deepEqual(ids(items), ["forward", "forward-intercept", "drop", "sep", "revert"]);
  assert.deepEqual(items[1].action, { type: "forward", interceptResponse: true });
  assert.equal(items[0].actionId, "checkpoint.forward-intercepted");
  assert.equal(items[4].disabled, true);
});

test("a held response has no intercept response, and a bad edit blocks Forward only", () => {
  const items = checkpointMenuFor({ ID: 1, Type: "response" }, { blocked: true, dirty: true });
  assert.deepEqual(ids(items), ["forward", "drop", "sep", "revert"]);
  assert.equal(items[0].disabled, true);
  assert.equal(items[1].disabled, undefined);
  assert.equal(items[3].disabled, undefined);
});
