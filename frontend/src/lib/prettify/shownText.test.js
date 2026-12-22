import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createShownText, PRETTIFY_LIMIT, SKELETON_MS } from "./shownText.js";
import { SLICE } from "../editorText.js";

const json = (body) => `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n${body}`;
const plain = (body) => `HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\n\r\n${body}`;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

// A prettify answered by hand, and a clock moved by hand.
function setup({ limit } = {}) {
  const scans = [];
  const prettify = (text, { format, signal }) =>
    new Promise((resolve, reject) => {
      const scan = { text, format, aborted: false, resolve, reject };
      signal.addEventListener("abort", () => {
        scan.aborted = true;
        reject(signal.reason);
      });
      scans.push(scan);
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
  const shown = createShownText({ prettify, timer, limit });
  const history = [];
  shown.subscribe((state) => history.push(state));
  return { shown, scans, wait, timers, history, state: () => get(shown) };
}

test("a body without a formatter shows raw at once", () => {
  const { shown, scans, state } = setup();
  shown.sync({ id: "a", text: plain("hi"), on: true });
  assert.equal(state().text, plain("hi"));
  assert.equal(state().doc, plain("hi"));
  assert.equal(state().prettified, false);
  assert.equal(state().pending, false);
  assert.equal(scans.length, 0);
});

test("with Prettify off the raw text shows at once", () => {
  const { shown, scans, state } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: false });
  assert.equal(state().text, json("[1]"));
  assert.equal(scans.length, 0);
});

test("nothing shows until the prettified text is ready, never the raw text", async () => {
  const { shown, scans, state, history } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  assert.equal(state().text, null);
  assert.equal(state().doc, null);
  assert.equal(state().pending, true);
  assert.equal(state().skeleton, false);
  scans[0].resolve("pretty");
  await settled();
  assert.equal(state().text, "pretty");
  assert.equal(state().prettified, true);
  assert.equal(state().pending, false);
  assert.ok(!history.some((seen) => seen.text === json("[1]")));
});

test("no state is without a text and without one on its way", async () => {
  const { shown, scans, history } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  scans[0].resolve("pretty");
  await settled();
  shown.sync({ id: "b", text: plain("b"), on: true });
  shown.sync({ id: "c", text: json("[2]"), on: true });
  assert.ok(history.slice(1).every((seen) => seen.pending || seen.text !== null));
});

test("the skeleton shows after its delay and goes with the text", async () => {
  const { shown, scans, state, wait, timers } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  wait(SKELETON_MS - 1);
  assert.equal(state().skeleton, false);
  wait(1);
  assert.equal(state().skeleton, true);
  scans[0].resolve("pretty");
  await settled();
  assert.equal(state().skeleton, false);
  assert.equal(timers.size, 0);
});

test("a quick text never shows the skeleton", async () => {
  const { shown, scans, wait, history } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  scans[0].resolve("pretty");
  await settled();
  wait(1000);
  assert.ok(!history.some((seen) => seen.skeleton));
});

test("another pair takes the text away at once, ends its scan, and never gets a late result", async () => {
  const { shown, scans, state, history } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  shown.sync({ id: "b", text: json("[2]"), on: true });
  assert.equal(scans[0].aborted, true);
  scans[0].resolve("pretty a");
  await settled();
  assert.equal(state().text, null);
  scans[1].resolve("pretty b");
  await settled();
  assert.equal(state().text, "pretty b");
  shown.sync({ id: "c", text: json("[3]"), on: true });
  assert.equal(state().text, null);
  assert.equal(state().prettified, false);
  assert.ok(!history.some((seen) => seen.text === "pretty a"));
});

test("the same input again changes nothing", async () => {
  const { shown, scans, history } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  scans[0].resolve("pretty");
  await settled();
  const seen = history.length;
  shown.sync({ id: "a", text: json("[1]"), on: true });
  assert.equal(scans.length, 1);
  assert.equal(history.length, seen);
});

test("Prettify turned on keeps the pair's raw text until the other is ready, or the skeleton", async () => {
  const { shown, scans, state, wait } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: false });
  shown.sync({ id: "a", text: json("[1]"), on: true });
  assert.equal(state().text, json("[1]"));
  assert.equal(state().pending, true);
  wait(SKELETON_MS);
  assert.equal(state().text, null);
  assert.equal(state().skeleton, true);
  scans[0].resolve("pretty");
  await settled();
  assert.equal(state().text, "pretty");
});

test("Prettify turned off ends the scan and shows the raw text", async () => {
  const { shown, scans, state } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  shown.sync({ id: "a", text: json("[1]"), on: false });
  assert.equal(scans[0].aborted, true);
  assert.equal(state().text, json("[1]"));
  assert.equal(state().pending, false);
});

test("a pair's text arriving after its empty one waits like a new one", () => {
  const { shown, state } = setup();
  shown.sync({ id: "a", text: "", on: true });
  assert.equal(state().text, "");
  shown.sync({ id: "a", text: json("[1]"), on: true });
  assert.equal(state().text, null);
});

test("a live change to the pair's text keeps what shows until the new text is ready", async () => {
  const { shown, scans, state } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  scans[0].resolve("pretty 1");
  await settled();
  shown.sync({ id: "a", text: json("[1,2]"), on: true });
  assert.equal(state().text, "pretty 1");
  scans[1].resolve("pretty 2");
  await settled();
  assert.equal(state().text, "pretty 2");
});

test("a formatter that fails leaves the raw text, never a skeleton", async (t) => {
  t.mock.method(console, "error", () => {});
  const { shown, scans, state, wait } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  wait(SKELETON_MS);
  scans[0].reject(new Error("the worker can't start"));
  await settled();
  assert.equal(state().text, json("[1]"));
  assert.equal(state().doc, json("[1]"));
  assert.equal(state().prettified, false);
  assert.equal(state().skeleton, false);
  assert.equal(state().pending, false);
});

test("a formatter that throws at once leaves the raw text too", async (t) => {
  t.mock.method(console, "error", () => {});
  const shown = createShownText({
    prettify: () => {
      throw new Error("no workers here");
    },
  });
  shown.sync({ id: "a", text: json("[1]"), on: true });
  await settled();
  assert.equal(get(shown).text, json("[1]"));
});

test("a body the formatter leaves as it is isn't prettified", async () => {
  const { shown, scans, state } = setup();
  shown.sync({ id: "a", text: json("1"), on: true });
  scans[0].resolve(json("1"));
  await settled();
  assert.equal(state().text, json("1"));
  assert.equal(state().prettified, false);
});

test("a body over the limit stays raw until asked, for that pair only", async () => {
  const { shown, scans, state } = setup({ limit: 4 });
  shown.sync({ id: "a", text: json("[1,2]"), on: true });
  assert.equal(state().text, json("[1,2]"));
  assert.equal(state().tooLarge, 5);
  assert.equal(scans.length, 0);

  shown.prettifyAnyway();
  assert.equal(state().tooLarge, 0);
  scans[0].resolve("pretty");
  await settled();
  assert.equal(state().text, "pretty");

  shown.sync({ id: "b", text: json("[1,2]"), on: true });
  assert.equal(state().tooLarge, 5);
  assert.equal(state().text, json("[1,2]"));
});

test("the limit counts the body alone, and only when Prettify is on and could do something", () => {
  const { shown, scans, state } = setup({ limit: 4 });
  shown.sync({ id: "a", text: json("[12]"), on: true });
  assert.equal(state().tooLarge, 0);
  assert.equal(scans.length, 1);
  shown.sync({ id: "b", text: json("[1,2]"), on: false });
  assert.equal(state().tooLarge, 0);
  shown.sync({ id: "c", text: plain("12345"), on: true });
  assert.equal(state().tooLarge, 0);
  assert.equal(PRETTIFY_LIMIT, 10 * 1024 * 1024);
});

test("the state has the raw body's length, which highlighting counts", async () => {
  const { shown, scans, state } = setup();
  shown.sync({ id: "a", text: json("[1,2]"), on: true });
  scans[0].resolve("a much longer prettified text");
  await settled();
  assert.equal(state().bodyLength, 5);
});

test("a bare body goes by the format it is given", async () => {
  const { shown, scans, state } = setup();
  shown.sync({ id: "a", text: "[1]", on: true, format: "json" });
  assert.equal(scans[0].format, "json");
  shown.sync({ id: "b", text: "[1]", on: true, format: null });
  assert.equal(state().text, "[1]");
});

test("a large text becomes an editor document, and the text stays whole", async () => {
  const { shown, scans, state } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  const pretty = "0123456\n".repeat(SLICE / 8 + 1);
  scans[0].resolve(pretty);
  while (state().pending) await settled();
  assert.equal(state().text, pretty);
  assert.equal(typeof state().doc, "object");
  assert.equal(state().doc.length, pretty.length);
});

test("a kept text shows at once, without another scan", async () => {
  const { shown, scans, state } = setup();
  const texts = new Map();
  const kept = { get: (raw) => texts.get(raw), set: (raw, value) => texts.set(raw, value) };
  shown.sync({ id: "a", text: json("[1]"), on: true, kept });
  scans[0].resolve("pretty");
  await settled();
  shown.sync({ id: "b", text: plain("b"), on: true });
  shown.sync({ id: "a", text: json("[1]"), on: true, kept });
  assert.equal(state().text, "pretty");
  assert.equal(state().prettified, true);
  assert.equal(scans.length, 1);
});

test("destroy ends the scan and its timer", async () => {
  const { shown, scans, state, timers } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  shown.destroy();
  assert.equal(scans[0].aborted, true);
  assert.equal(timers.size, 0);
  await settled();
  assert.equal(state().text, null);
});

test("a copy takes the text on show", async () => {
  const { shown, scans } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  scans[0].resolve("pretty");
  await settled();
  assert.equal(shown.textFor("a"), "pretty");
  shown.sync({ id: "a", text: json("[1]"), on: false });
  assert.equal(shown.textFor("a"), json("[1]"));
});

test("a copy takes the raw text while the prettified text is on its way, skeleton or not", () => {
  const { shown, wait, state } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  assert.equal(shown.textFor("a"), json("[1]"));
  wait(SKELETON_MS);
  assert.equal(state().skeleton, true);
  assert.equal(shown.textFor("a"), json("[1]"));
});

test("a copy takes the newer raw text while an older one is still on show", async () => {
  const { shown, scans } = setup();
  shown.sync({ id: "a", text: json("[1]"), on: true });
  scans[0].resolve("pretty");
  await settled();
  shown.sync({ id: "a", text: json("[1,2]"), on: true });
  assert.equal(shown.textFor("a"), json("[1,2]"));
});

test("a copy of a pair the pane doesn't hold takes the raw text given, never the pane's", async () => {
  const { shown, scans } = setup();
  assert.equal(shown.textFor("a", "raw a"), "raw a");
  shown.sync({ id: "a", text: json("[1]"), on: true });
  scans[0].resolve("pretty");
  await settled();
  assert.equal(shown.textFor("b", "raw b"), "raw b");
  assert.equal(shown.textFor("b"), "");
  shown.sync({ id: "b", text: json("[2]"), on: true });
  assert.equal(shown.textFor("a", "raw a"), "raw a");
  assert.equal(shown.textFor("b"), json("[2]"));
});

test("a copy before the pair's text is read takes the raw text given; numeric and string IDs match", () => {
  const { shown } = setup();
  shown.sync({ id: 7, text: "", on: true });
  assert.equal(shown.textFor("7", "raw"), "raw");
  shown.sync({ id: 7, text: plain("hi"), on: true });
  assert.equal(shown.textFor("7", "raw"), plain("hi"));
});

test("a prettifier that fails leaves the raw text, says so, and nothing is kept of it", async (t) => {
  t.mock.method(console, "error", () => {});
  const { shown, scans, state } = setup();
  const cache = new Map();
  const kept = { get: (raw) => cache.get(raw), set: (raw, value) => cache.set(raw, value) };
  const text = json("[1]");
  shown.sync({ id: "a", text, on: true, kept });
  scans[0].reject(new Error("the worker failed"));
  await settled();
  assert.equal(state().text, text);
  assert.equal(state().prettified, false);
  assert.equal(state().failed, true);
  assert.equal(cache.size, 0);

  // Coming back to it tries again.
  shown.sync({ id: "b", text: plain("x"), on: true, kept });
  assert.equal(state().failed, false);
  shown.sync({ id: "a", text, on: true, kept });
  scans[1].resolve("pretty");
  await settled();
  assert.equal(state().text, "pretty");
  assert.equal(cache.size, 1);
});

test("a body still in chunks stays raw and says so", () => {
  const { shown, scans, state } = setup();
  const text = 'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n3\r\n[1]\r\n0\r\n\r\n';
  shown.sync({ id: "a", text, on: true });
  assert.equal(state().text, text);
  assert.equal(state().chunked, true);
  assert.equal(scans.length, 0);
  shown.sync({ id: "b", text: plain("x"), on: true });
  assert.equal(state().chunked, false);
});
