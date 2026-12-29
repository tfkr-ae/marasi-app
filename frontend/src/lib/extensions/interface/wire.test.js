import { test } from "node:test";
import assert from "node:assert/strict";
import { json } from "./arguments.js";
import { createWire } from "./wire.js";

/** Two ends whose texts wait in `on`, for the test to deliver. */
function pair(key = "k") {
  const on = [];
  const got = [];
  const from = createWire(key, { send: (text) => on.push(text), receive() {} });
  const to = createWire(key, { send() {}, receive: (message) => got.push(message) });
  return { from, to, on, got };
}

test("messages arrive whole and in the order they were said, however their texts came", () => {
  const { from, to, on, got } = pair();
  const said = [{ a: [1, "é\u2028", null, true] }, { b: undefined, c: Infinity }, { bytes: new Uint8Array([0, 255]), none: new Uint8Array() }, { $marasi: "bytes", value: "AA==" }];
  for (const message of said) from.say(message);
  for (const text of [on[2], on[0], on[0], on[3], on[1]]) to.hear(text);
  assert.deepEqual(got, said);
});

test("a text without the key counts for nothing", () => {
  const { to, got } = pair();
  for (const text of ["x 1 {}", "k1 {}", "1 {}", "", null, { key: "k" }]) to.hear(text);
  assert.deepEqual(got, []);
});

test("what can't be sent arrives as something every check refuses, and stops nothing else", () => {
  const { from, to, on, got } = pair();
  const loop = {};
  loop.loop = loop;
  for (const value of [new Map([[1, 2]]), new Date(0), loop, () => {}, 1n]) from.say({ value });
  from.say("last");
  on.forEach((text) => to.hear(text));
  assert.equal(got.pop(), "last");
  assert.equal(got.length, 5);
  for (const { value } of got) assert.throws(() => json(value, "value"), { code: "invalid_argument" });
});
