import { test } from "node:test";
import assert from "node:assert/strict";
import { createDetailsCache } from "./detailsCache.js";

const read = (request, response = "") => ({ Request: { Raw: request }, Response: { Raw: response } });
const pretty = (text) => ({ text, doc: text });

test("a pair's read comes back until its row changes", () => {
  const cache = createDetailsCache();
  const row = {};
  const details = read("abc");
  cache.set("a", row, details);
  assert.equal(cache.get("a", row), details);
  assert.equal(cache.has("a", row), true);
  assert.equal(cache.has("a", {}), false);
  assert.equal(cache.get("a", {}), null);
  assert.equal(cache.get("a", row), null);
  assert.equal(cache.size, 0);
});

test("the least recently shown pair leaves first, by count and by size", () => {
  const row = {};
  const few = createDetailsCache({ maxPairs: 2 });
  few.set("a", row, read("a"));
  few.set("b", row, read("b"));
  few.get("a", row);
  few.has("b", row);
  few.set("c", row, read("c"));
  assert.equal(few.get("b", row), null);
  assert.ok(few.get("a", row));

  const small = createDetailsCache({ maxSize: 10 });
  small.set("a", row, read("1234"));
  small.set("b", row, read("1234"));
  small.set("c", row, read("12", "34"));
  assert.equal(small.get("a", row), null);
  assert.equal(small.size, 8);
});

test("a pair over half the room isn't kept", () => {
  const cache = createDetailsCache({ maxSize: 10 });
  cache.set("a", {}, read("123456"));
  assert.equal(cache.size, 0);
});

test("prettified text is kept with its pair, by part and raw text, and counts", () => {
  const cache = createDetailsCache({ maxSize: 40 });
  const row = {};
  cache.set("a", row, read("12", "34"));
  cache.kept("a", "response").set("34", pretty("3\n4"));
  assert.equal(cache.kept("a", "response").get("34").text, "3\n4");
  assert.equal(cache.kept("a", "response").get("35"), undefined);
  assert.equal(cache.kept("a", "request").get("34"), undefined);
  assert.equal(cache.size, 7);

  cache.kept("a", "response").set("34", pretty("3 4 "));
  assert.equal(cache.size, 8);
  cache.kept("a", "request").set("12", { text: "123", doc: { length: 3 } });
  assert.equal(cache.size, 14);

  cache.get("a", {});
  assert.equal(cache.size, 0);
  assert.equal(cache.kept("a", "response").get("34"), undefined);
});

test("prettified text makes room by dropping older pairs, and is left out when it is too large", () => {
  const cache = createDetailsCache({ maxSize: 20 });
  const row = {};
  cache.set("a", row, read("123456789"));
  cache.set("b", row, read("1234"));
  cache.kept("b", "request").set("1234", pretty("1234567"));
  assert.equal(cache.kept("b", "request").get("1234"), undefined);
  cache.kept("b", "request").set("1234", pretty("123456"));
  assert.equal(cache.size, 19);
  cache.set("c", row, read("12"));
  assert.equal(cache.get("a", row), null);
  assert.ok(cache.get("b", row));
});

test("a pair no longer kept takes no text", () => {
  const cache = createDetailsCache();
  cache.kept("gone", "request").set("x", pretty("y"));
  assert.equal(cache.size, 0);
});
