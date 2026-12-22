import test from "node:test";
import assert from "node:assert/strict";
import { median, summarize, judge, loosened, misses } from "./report.js";
import { jsonBody, httpResponse } from "./bodies.js";

test("median takes the middle of an odd count and the mean of the middle two of an even one", () => {
  assert.equal(median([9, 1, 5]), 5);
  assert.equal(median([1, 2, 10, 20]), 6);
});

const sample = (over) => ({ body: "json-1mb", mode: "auto", kind: "prettified", roundTrip: 10, showing: 40, freeze: 20, ...over });

test("summarize gives the median and the worst of each measure, per body, mode and kind", () => {
  const rows = summarize([
    sample({ showing: 40, freeze: 20 }),
    sample({ showing: 90, freeze: 21 }),
    sample({ showing: 50, freeze: 80 }),
    sample({ kind: "raw", roundTrip: null, showing: 30, freeze: 8 }),
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].showing, { median: 50, worst: 90 });
  assert.deepEqual(rows[0].freeze, { median: 21, worst: 80 });
  assert.equal(rows[0].runs, 3);
  assert.equal(rows[1].roundTrip, null);
});

test("judge holds a target only up to its limit, for the median and the worst apart", () => {
  const targets = { showing: { "json-1mb": 150 }, freeze: 50 };
  const [showing, freeze] = judge(
    summarize([sample({ showing: 150, freeze: 50 }), sample({ showing: 150, freeze: 50 }), sample({ showing: 151, freeze: 51 })]),
    targets,
  );
  assert.deepEqual([showing.measure, showing.medianHolds, showing.worstHolds], ["showing", true, false]);
  assert.deepEqual([freeze.measure, freeze.medianHolds, freeze.worstHolds], ["freeze", true, false]);
});

test("judge leaves raw rows out: the targets are Prettify's", () => {
  assert.deepEqual(judge(summarize([sample({ kind: "raw", showing: 9999, freeze: 9999 })]), { showing: { "json-1mb": 150 }, freeze: 50 }), []);
});

test("jsonBody is valid one-line JSON of about the size asked for, the same each time", () => {
  const body = jsonBody(100_000);
  assert.ok(body.length >= 100_000 && body.length < 100_300, `length ${body.length}`);
  assert.ok(!body.includes("\n"));
  assert.ok(Array.isArray(JSON.parse(body)));
  assert.equal(body, jsonBody(100_000));
});

test("httpResponse puts the body after a head naming its type", () => {
  const text = httpResponse("[1]", "application/json");
  assert.match(text, /^HTTP\/1\.1 200 OK\r\n/);
  assert.match(text, /\r\nContent-Type: application\/json\r\n/);
  assert.ok(text.endsWith("\r\n\r\n[1]"));
});

test("loosened limits are missed only by a median past that many times the target", () => {
  const limits = loosened(5, { showing: { "json-1mb": 150 }, freeze: 50 });
  assert.deepEqual(limits, { showing: { "json-1mb": 750 }, freeze: 250 });
  const slow = [sample({ showing: 700, freeze: 240 }), sample({ showing: 740, freeze: 900 }), sample({ showing: 2000, freeze: 250 })];
  assert.deepEqual(misses(judge(summarize(slow), limits)), []);
  assert.deepEqual(misses(judge(summarize([sample({ showing: 751, freeze: 20 })]), limits)), ["json-1mb, highlighting auto: showing 751 ms, limit 750"]);
});
