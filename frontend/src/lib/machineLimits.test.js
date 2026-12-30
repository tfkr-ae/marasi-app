import { test } from "node:test";
import assert from "node:assert/strict";
import { limitField, limitText, limitUpdate, parseLimit } from "./machineLimits.js";

const size = { key: "body_threshold" };
const count = { key: "documents.rig_max_count", count: true };
const quota = { key: "documents.client_quota_bytes", unlimited: true };
const MB = 1024 * 1024;

test("a size shows and is typed in MB, a count as it is, and no limit as an empty field", () => {
  for (const [limit, value, field, text] of [
    [size, 64 * MB, "64", "64 MB"],
    [size, 2048 * MB, "2048", "2048 MB"],
    [size, 1.5 * MB, "1.5", "1.5 MB"],
    [count, 1000, "1000", "1000"],
    [quota, 0, "", "Unlimited"],
  ]) {
    assert.equal(limitField(limit, value), field);
    assert.equal(limitText(limit, value), text);
    assert.deepEqual(parseLimit(limit, field), { value });
  }
});

test("a size the CLI set in bytes never shows as 0", () => {
  assert.equal(limitField(size, 512), "0.00049");
  assert.equal(limitField(size, 64 * MB + 1), "64");
});

test("an empty field is 0, the default, and 0 is unlimited where that is allowed", () => {
  assert.deepEqual(parseLimit(size, " "), { value: 0 });
  assert.deepEqual(parseLimit(quota, "0"), { value: 0 });
});

test("what can't be a limit is refused with what to type", () => {
  for (const [limit, text, error] of [
    [size, "2 GB", "Enter a number of MB"],
    [size, "1,5", "Enter a number of MB"],
    [size, "-1", "Enter a number of MB"],
    [size, "0", "Must be more than 0"],
    [size, "9000000000000", "Too large"],
    [count, "1.5", "Enter a whole number"],
    [count, "0", "Must be more than 0"],
  ]) {
    assert.deepEqual(parseLimit(limit, text), { error }, text);
  }
});

test("an update names only its own limit", () => {
  assert.deepEqual(limitUpdate("body_threshold", 5), { body_threshold: 5 });
  assert.deepEqual(limitUpdate("documents.rig_max_count", 0), { documents: { rig_max_count: 0 } });
});
