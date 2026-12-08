import { test } from "node:test";
import assert from "node:assert/strict";
import { checkpointMenuFor } from "./itemMenu.js";

const ids = (items) => items.map((item) => (item === "sep" ? item : item.id));

test("a held request offers Forward, Forward + intercept response, Drop and Revert edit", () => {
  const items = checkpointMenuFor({ ID: 1, Type: "request" });
  assert.deepEqual(ids(items), ["forward", "forward-intercept", "drop", "sep", "copy-url", "revert"]);
  assert.deepEqual(items[1].action, { type: "forward", interceptResponse: true });
  assert.equal(items[0].actionId, "checkpoint.forward-intercepted");
  assert.equal(items[5].disabled, true);
});

test("a held response has no intercept response, and a bad edit blocks Forward only", () => {
  const items = checkpointMenuFor({ ID: 1, Type: "response" }, { blocked: true, dirty: true });
  assert.deepEqual(ids(items), ["forward", "drop", "sep", "copy-url", "revert"]);
  assert.equal(items[0].disabled, true);
  assert.equal(items[1].disabled, undefined);
  assert.equal(items[4].disabled, undefined);
});

test("Copy URL waits for the item's URL", () => {
  const off = checkpointMenuFor({ ID: 1, Type: "response" }).find((item) => item.id === "copy-url");
  assert.equal(off.disabled, true);
  assert.equal(off.hint, "No URL yet");
  const on = checkpointMenuFor({ ID: 1, Type: "response" }, { url: "https://a.test/x" }).find((item) => item.id === "copy-url");
  assert.equal(on.disabled, undefined);
  assert.deepEqual(on.action, { type: "copy-url" });
});
