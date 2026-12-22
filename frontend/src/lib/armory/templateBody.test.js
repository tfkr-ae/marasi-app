import { test, after } from "node:test";
import assert from "node:assert/strict";
import { templateBody } from "./templateBody.js";
import { createPrettifier } from "../prettify/client.js";
import { threadWorker } from "../prettify/testWorker.js";

const head = (rest = "") => `POST /orders/@@7@@ HTTP/1.1\nHost: shop.example\nContent-Type: application/json${rest}\n\n`;

test("a template's body starts where its message's does", () => {
  const text = `${head()}{"a":@@1@@}`;
  assert.deepEqual(templateBody(text), { from: head().length, format: "json" });
  assert.deepEqual(templateBody("GET /@@1@@ HTTP/1.1\nHost: shop.example\n\n"), { from: 40, format: null });
});

test("a marker that starts in the head and ends in the body stays whole", () => {
  const start = `${head("\nX-Id: @@1")}{"a":1`;
  assert.deepEqual(templateBody(`${start}@@.hex(),"b":[@@2@@]}`), { from: `${start}@@.hex()`.length, format: "json" });
  const open = `${head("\nX-Id: @@1")}{"a":1}`;
  assert.equal(templateBody(open).from, open.length);
});

test("a template with a message framing has no body to lay out", () => {
  for (const framing of ["grpc", "grpc-web", "connect"]) assert.equal(templateBody(`${head()}--- message ---\n{"a":1}`, framing).format, null);
});

test("the worker prettifies a template's body and puts it back on one line", async () => {
  const workers = [];
  const run = createPrettifier(() => {
    workers.push(threadWorker());
    return workers.at(-1);
  });
  after(() => workers.forEach((worker) => worker.terminate()));
  const text = `${head()}{"a":"id-@@1  2@@.upper()","b":[{{uuid}}]}`;
  const pretty = await run(text, { ...templateBody(text), job: "prettifyTemplate" });
  assert.equal(pretty, `${head()}{\n  "a": "id-@@1  2@@.upper()",\n  "b": [\n    {{uuid}}\n  ]\n}`);
  assert.equal(await run(pretty, { ...templateBody(pretty), job: "compactTemplate" }), text);
});

test("a template's chunk sizes can be markers", () => {
  for (const size of ["f", "@@5@@", "1@@a@@.upper()", "{{len}}", "@@1\n2@@"]) {
    assert.equal(templateBody(`POST / HTTP/1.1\nContent-Type: text/html\nTransfer-Encoding: chunked\n\n${size}\n<div><p>x</p></div>\n0\n\n`).format, null, size);
  }
});
