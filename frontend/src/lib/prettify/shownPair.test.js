import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { prettify as format } from "./formatters.js";
import { messageBody } from "../httpHighlight.js";
import { lineDiff } from "../launchpad/lineDiff.js";
import { createShownPair } from "./shownPair.js";
import { SKELETON_MS } from "./shownText.js";

const json = (body) => `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n${body}`;
const plain = (body) => `HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\n\r\n${body}`;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

// A prettify answered by hand, and timers run by hand.
function setup({ limit, compare = async (a, b) => `${a} | ${b}` } = {}) {
  const scans = [];
  const prettify = (text, { signal }) =>
    new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
      scans.push({ text, resolve, reject, signal });
    });
  const timers = new Set();
  const timer = {
    set: (run, ms) => {
      const entry = { run, ms };
      timers.add(entry);
      return entry;
    },
    clear: (entry) => timers.delete(entry),
  };
  const wait = (ms) => {
    for (const entry of [...timers]) {
      entry.ms -= ms;
      if (entry.ms > 0) continue;
      timers.delete(entry);
      entry.run();
    }
  };
  const shown = createShownPair({ prettify, timer, limit, compare });
  const history = [];
  shown.subscribe((state) => history.push(state));
  const state = () => get(shown);
  const texts = () => [state().a?.text ?? null, state().b?.text ?? null];
  return { shown, scans, wait, history, state, texts };
}

test("two one-line JSON bodies compare line by line once prettified", async () => {
  const prettify = async (text) => {
    const { from, format: name } = messageBody(text);
    return text.slice(0, from) + format(text.slice(from), name);
  };
  const shown = createShownPair({ prettify, compare: async (a, b) => lineDiff(a, b) });
  shown.sync({ id: "1", a: json('{"id":7,"role":"user","ok":true}'), b: json('{"id":7,"role":"admin","ok":true}'), on: true });
  await settled();
  const { a, b, diff } = get(shown);
  const changed = (text, from, to) => diff.changes.map((change) => text.slice(0, change[from]).split("\n").length + ":" + text.slice(change[from], change[to]));
  // The third line of each body, after the head's three.
  assert.deepEqual(changed(a.text, "fromA", "toA"), ["6:user"]);
  assert.deepEqual(changed(b.text, "fromB", "toB"), ["6:admin"]);
});

test("both sides show together, never one prettified beside a raw one", async () => {
  const { shown, scans, history, texts } = setup();
  shown.sync({ id: "1", a: json("[1]"), b: json("[2]"), on: false });
  await settled();
  assert.deepEqual(texts(), [json("[1]"), json("[2]")]);
  shown.sync({ id: "1", a: json("[1]"), b: json("[2]"), on: true });
  scans[1].resolve("pretty b");
  await settled();
  assert.deepEqual(texts(), [json("[1]"), json("[2]")]);
  scans[0].resolve("pretty a");
  await settled();
  assert.deepEqual(texts(), ["pretty a", "pretty b"]);
  const isPretty = (side) => side.text.startsWith("pretty");
  assert.ok(history.every(({ a, b }) => (a === null) === (b === null) && (!a || isPretty(a) === isPretty(b))));
});

test("a side that can't be prettified keeps both raw", async () => {
  const { shown, scans, texts, state } = setup();
  shown.sync({ id: "1", a: json("[1]"), b: plain("no"), on: true });
  await settled();
  assert.deepEqual(texts(), [json("[1]"), plain("no")]);
  assert.equal(state().pending, false);
  assert.equal(scans.length, 0);
});

test("a side over the limit keeps both raw until asked", async () => {
  const { shown, scans, texts, state } = setup({ limit: 5 });
  shown.sync({ id: "1", a: json("[1]"), b: json("[1,2,3]"), on: true });
  await settled();
  assert.deepEqual(texts(), [json("[1]"), json("[1,2,3]")]);
  assert.equal(state().tooLarge, 7);
  assert.equal(scans.length, 0);

  shown.prettifyAnyway();
  scans[0].resolve("pretty a");
  scans[1].resolve("pretty b");
  await settled();
  assert.deepEqual(texts(), ["pretty a", "pretty b"]);
  assert.equal(state().tooLarge, 0);

  shown.sync({ id: "2", a: json("[1,2,3]"), b: json("[1]"), on: true });
  assert.equal(state().tooLarge, 7);
});

test("another pair's texts leave at once, and the skeleton stands in for both", async () => {
  const { shown, scans, wait, texts, state } = setup();
  shown.sync({ id: "1", a: json("[1]"), b: json("[2]"), on: false });
  await settled();
  shown.sync({ id: "2", a: json("[3]"), b: json("[4]"), on: true });
  assert.deepEqual(texts(), [null, null]);
  scans[0].resolve("pretty 3");
  await settled();
  assert.equal(state().skeleton, false);
  wait(SKELETON_MS);
  assert.deepEqual(texts(), [null, null]);
  assert.equal(state().skeleton, true);
  scans[1].resolve("pretty 4");
  await settled();
  assert.deepEqual(texts(), ["pretty 3", "pretty 4"]);
  assert.equal(state().skeleton, false);
});

test("the same input again changes nothing, and destroy ends the work", () => {
  const { shown, scans, history } = setup();
  const input = { id: "1", a: json("[1]"), b: json("[2]"), on: true };
  shown.sync(input);
  const seen = history.length;
  shown.sync({ ...input });
  assert.equal(history.length, seen);
  assert.equal(scans.length, 2);
  shown.destroy();
  assert.ok(scans.every((scan) => scan.signal.aborted));
});

test("the diff is of the texts on show, and an older one's never shows", async () => {
  const answers = [];
  const compare = (a, b) => new Promise((resolve, reject) => answers.push({ texts: [a, b], resolve, reject }));
  const { shown, texts, state, wait } = setup({ compare });
  shown.sync({ id: "1", a: plain("1"), b: plain("2"), on: true });
  assert.deepEqual(answers[0].texts, [plain("1"), plain("2")]);
  assert.deepEqual(texts(), [null, null]);
  shown.sync({ id: "2", a: plain("3"), b: plain("4"), on: true });
  wait(SKELETON_MS);
  assert.equal(state().skeleton, true);
  answers[0].resolve("old");
  await settled();
  assert.deepEqual(texts(), [null, null]);
  answers[1].resolve("new");
  await settled();
  assert.deepEqual(texts(), [plain("3"), plain("4")]);
  assert.equal(state().diff, "new");
});

test("a diff that fails leaves the texts", async (t) => {
  t.mock.method(console, "error", () => {});
  const { shown, texts, state } = setup({ compare: () => Promise.reject(new Error("no")) });
  shown.sync({ id: "1", a: plain("1"), b: plain("2"), on: true });
  await settled();
  assert.deepEqual(texts(), [plain("1"), plain("2")]);
  assert.equal(state().diff, null);
});

test("a side whose prettifier fails takes both back to raw", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const first of [0, 1]) {
    const { shown, scans, history, texts, state } = setup();
    shown.sync({ id: "1", a: json("[1]"), b: json("[2]"), on: true });
    const answers = [() => scans[0].reject(new Error("the worker failed")), () => scans[1].resolve("pretty b")];
    answers[first]();
    await settled();
    answers[1 - first]();
    await settled();
    assert.deepEqual(texts(), [json("[1]"), json("[2]")]);
    assert.equal(state().pending, false);
    assert.equal(state().diff, `${json("[1]")} | ${json("[2]")}`);
    assert.ok(history.every(({ b }) => b?.text !== "pretty b"));
  }
});
