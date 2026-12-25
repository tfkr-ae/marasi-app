import { test } from "node:test";
import assert from "node:assert/strict";
import { latestRequest } from "./latestRequest.js";

test("only the latest of overlapping requests is still current", () => {
  const requests = latestRequest();
  const a = requests.start();
  assert.equal(a(), true);
  const b = requests.start();
  assert.equal(a(), false);
  assert.equal(b(), true);
});

test("separate request lines don't supersede each other", () => {
  const one = latestRequest();
  const two = latestRequest();
  const a = one.start();
  two.start();
  assert.equal(a(), true);
});
