import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { createPrettifier } from "./client.js";
import { threadWorker } from "./testWorker.js";
import { templateBody } from "../armory/templateBody.js";

// A prettifier on real worker threads, and the workers it started, which end
// with the test `t`.
function setup(t, spawn = () => threadWorker()) {
  const workers = [];
  const prettify = createPrettifier(() => {
    const worker = spawn();
    workers.push(worker);
    return worker;
  });
  t.after(() => workers.forEach((worker) => worker.terminate()));
  return { prettify, workers };
}

const response = (type, body) => `HTTP/1.1 200 OK\r\nContent-Type: ${type}\r\nX: [1,2]\r\n\r\n${body}`;
// Long enough that a scan of it is still running when a test cancels it.
const HUGE = `[${"1,".repeat(8_000_000)}1]`;

test("an HTTP message gets its body prettified and its head left alone", async (t) => {
  const { prettify } = setup(t);
  assert.equal(await prettify(response("application/json", '{"a":[1]}')), response("application/json", '{\n  "a": [\n    1\n  ]\n}'));
  assert.equal(await prettify(response("application/x-www-form-urlencoded", "a=1&b=2")), response("application/x-www-form-urlencoded", "a=1&\nb=2"));
});

test("a body given with its format is prettified whole", async (t) => {
  const { prettify } = setup(t);
  assert.equal(await prettify("[1]", { format: "json" }), "[\n  1\n]");
});

test("a job other than prettifying runs on the body alone", async (t) => {
  const { prettify } = setup(t);
  const pretty = response("application/json", '{\n  "a": [\n    1\n  ]\n}');
  assert.equal(await prettify(pretty, { job: "compact" }), response("application/json", '{"a":[1]}'));
  const lines = '{"a":1}\n{"b":2}';
  assert.equal(await prettify(lines, { format: "json", job: "prettifyToSend" }), lines);
  assert.equal(await prettify(`head ${lines}`, { from: 5, format: "json", job: "prettify" }), 'head {\n  "a": 1\n}\n{\n  "b": 2\n}');
});

test("text with nothing to prettify comes back without starting a worker", async (t) => {
  const { prettify, workers } = setup(t);
  for (const text of ["", "HTTP/1.1 204 No Content\r\n\r\n", response("image/png", "\u0000PNG"), response("text/plain", "a b")]) {
    assert.equal(await prettify(text), text);
  }
  assert.equal(await prettify("[1]", { format: null }), "[1]");
  assert.equal(workers.length, 0);
});

test("cancelling ends a running scan, and the next text is prettified", { timeout: 20_000 }, async (t) => {
  const { prettify, workers } = setup(t);
  await prettify("[1]", { format: "json" });
  const controller = new AbortController();
  const scan = prettify(HUGE, { format: "json", signal: controller.signal });
  await sleep(50);
  controller.abort();
  await assert.rejects(scan, { name: "AbortError" });
  await workers[0].exited;
  assert.equal(await prettify("[2]", { format: "json" }), "[\n  2\n]");
});

test("cancelling one text leaves another running", async (t) => {
  const { prettify } = setup(t);
  const controller = new AbortController();
  const cancelled = prettify(HUGE, { format: "json", signal: controller.signal });
  const other = prettify("[1]", { format: "json" });
  controller.abort();
  await assert.rejects(cancelled, { name: "AbortError" });
  assert.equal(await other, "[\n  1\n]");
});

test("an already cancelled text starts nothing", async (t) => {
  const { prettify, workers } = setup(t);
  await assert.rejects(prettify("[1]", { format: "json", signal: AbortSignal.abort() }), { name: "AbortError" });
  assert.equal(workers.length, 0);
});

test("a small text doesn't wait for a big one", { timeout: 20_000 }, async (t) => {
  const { prettify } = setup(t);
  const controller = new AbortController();
  const order = [];
  const big = prettify(HUGE, { format: "json", signal: controller.signal }).then(() => order.push("big"), () => {});
  await prettify("[1]", { format: "json" }).then(() => order.push("small"));
  controller.abort();
  await big;
  assert.deepEqual(order, ["small"]);
});

test("texts one after another share a worker", async (t) => {
  const { prettify, workers } = setup(t);
  for (let i = 0; i < 5; i++) await prettify(`[${i}]`, { format: "json" });
  assert.equal(workers.length, 1);
});

test("a worker that fails rejects, and the next text gets a new one", async (t) => {
  let broken = true;
  const { prettify, workers } = setup(t, () => threadWorker(broken ? "data:text/javascript,throw new Error('broken')" : undefined));
  await assert.rejects(prettify("[1]", { format: "json" }), /worker failed: broken/);
  broken = false;
  // A job that throws, as one does whose result is too long for a string.
  await assert.rejects(prettify("[1]", { format: "json", job: "none" }), /worker failed/);
  assert.equal(await prettify("[1]", { format: "json" }), "[\n  1\n]");
  assert.equal(workers.length, 3);
});

test("a template's Content-Length follows Prettify, when it was right for its fallbacks", async (t) => {
  const { prettify } = setup(t);
  const template = (length, body, ...fields) => [`POST /@@a@@ HTTP/1.1`, ...fields, `Content-Length: ${length}`, "Content-Type: application/json", "", body].join("\r\n");
  const run = (text, job) => prettify(text, { ...templateBody(text), job });
  const ONE = '{"n":"é"}'; // 10 bytes
  const LAID = '{\n  "n": "é"\n}'; // 15
  assert.equal(await run(template(10, ONE), "prettifyTemplate"), template(15, LAID));
  assert.equal(await run(template(15, LAID, "X: {{uuid}}"), "compactTemplate"), template(10, ONE, "X: {{uuid}}"));
  // An escape is sent as one character.
  assert.equal(await run(template(6, '["a\\@"]'), "prettifyTemplate"), template(10, '[\n  "a\\@"\n]'));
  // A marker is sent as its fallback, or a payload Marasi counts itself.
  assert.equal(await run(template(5, '["@@a@@"]'), "prettifyTemplate"), template(9, '[\n  "@@a@@"\n]'));
  assert.equal(await run(template(40, '["{{uuid}}"]'), "prettifyTemplate"), template(44, '[\n  "{{uuid}}"\n]'));
  for (const [length, body, ...fields] of [
    [9, ONE], [9, '["@@a@@"]'], [12, '["{{uuid}}"]'], [10, '["a","@@1"]'],
    [10, ONE, "Content-Length: @@10@@"], [10, ONE, "@@Content-Length@@: 5"], [10, ONE, "@@Transfer-Encoding@@: x"], [10, ONE, '{{"content-length"}}: 5'],
    ["{{len}}", ONE], ["@@10@@", ONE], ["1@@0@@", ONE], [10, ONE, "Transfer-Encoding: x"], [10, ONE, "{{if .X}}", "A: b{{end}}"], [10, ONE, "A: @@", "@@Content-Length: 4"],
  ]) {
    const text = template(length, body, ...fields);
    const pretty = await run(text, "prettifyTemplate");
    assert.equal(pretty.slice(0, templateBody(pretty).from), text.slice(0, templateBody(text).from), text);
  }
});

test("a worker that fails while it waits is not used", async (t) => {
  t.mock.method(console, "error", () => {});
  let broken = false;
  const { prettify, workers } = setup(t, () => threadWorker(broken ? "data:text/javascript,throw new Error('broken')" : undefined));
  const controller = new AbortController();
  const scan = prettify(HUGE, { format: "json", signal: controller.signal });
  broken = true;
  controller.abort();
  await assert.rejects(scan, { name: "AbortError" });
  await workers[1].exited;
  broken = false;
  assert.equal(await prettify("[1]", { format: "json" }), "[\n  1\n]");
});
