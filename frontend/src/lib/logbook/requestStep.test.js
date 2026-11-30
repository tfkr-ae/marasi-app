import test from "node:test";
import assert from "node:assert/strict";
import { indexOfRequest, stepRequest } from "./requestStep.js";

test("the picked request's place compares IDs as strings", () => {
  assert.equal(indexOfRequest([3, 7, 9], "7"), 1);
  assert.equal(indexOfRequest(["3", "7"], 3), 0);
  assert.equal(indexOfRequest([3, 7], 4), -1);
  assert.equal(indexOfRequest([3, 7], null), -1);
});

test("a step moves one request either way", () => {
  assert.equal(stepRequest([3, 7, 9], 7, 1), 9);
  assert.equal(stepRequest([3, 7, 9], 7, -1), 3);
});

test("a step past either end stays put", () => {
  assert.equal(stepRequest([3, 7, 9], 3, -1), 3);
  assert.equal(stepRequest([3, 7, 9], 9, 1), 9);
});

test("with nothing picked a step lands on the first request", () => {
  assert.equal(stepRequest([3, 7], null, 1), 3);
  assert.equal(stepRequest([], null, 1), null);
});
