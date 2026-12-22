import { test } from "node:test";
import assert from "node:assert/strict";
import { pairsText, readSide } from "./copiedText.js";

const pairs = [{ ID: 1 }, { ID: 2 }];
const readRaw = async (pair) => `raw ${pair.ID}`;
// Pair 1 is open, and shows its prettified text.
const openText = (id, side) => (id === 1 ? `shown ${side}` : "");

test("the open pair gives what its pane shows, without a read", async () => {
  const readRaw = () => assert.fail("read");
  assert.equal(await pairsText([pairs[0]], "request", { openText, readRaw }), "shown request");
  assert.equal(await pairsText([pairs[0]], "response", { openText, readRaw }), "shown response");
});

test("a pair that isn't open gives its raw text", async () => {
  assert.equal(await pairsText([pairs[1]], "request", { openText, readRaw }), "raw 2");
});

test("several pairs give their raw text, the open one's too", async () => {
  assert.equal(await pairsText(pairs, "request", { openText, readRaw }), "raw 1\n\nraw 2");
});

test("pairs without a text are left out", async () => {
  const readRaw = async (pair) => (pair.ID === 1 ? "" : "raw 2");
  assert.equal(await pairsText(pairs, "response", { openText, readRaw }), "raw 2");
});

test("a side read for a copy gives its text, its error, or nothing once superseded", async () => {
  const getDetails = async (id) => (id === 1 ? { Request: { Raw: "req" }, Response: { Raw: "res" } } : null);
  assert.deepEqual(await readSide(1, "request", getDetails), { text: "req" });
  assert.deepEqual(await readSide(1, "response", getDetails), { text: "res" });
  assert.deepEqual(await readSide(2, "response", getDetails), { text: "" });
  const error = new Error("offline");
  assert.deepEqual(await readSide(1, "request", () => Promise.reject(error)), { error });
  const superseded = Object.assign(new Error("moved on"), { code: "superseded" });
  assert.equal(await readSide(1, "request", () => Promise.reject(superseded)), null);
});
