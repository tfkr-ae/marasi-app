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

test("a template with branches or loops isn't offered Prettify; the words elsewhere don't count", () => {
  const json = (body) => templateBody(`POST / HTTP/1.1\r\nContent-Type: application/json\r\n\r\n${body}`).format;
  for (const body of ['{"a":{{if .X}}1{{else}}2{{end}}}', '[{{- range $i := .X -}}1,{{end}}2]', '{{ with .X }}[1]{{end}}']) assert.equal(json(body), null, body);
  for (const body of ['{"a":"{{uuid}}"}', '{"a":"if {{.Payload 0 "if"}} end"}', '{"a":"@@{{if}}@@"}', '{"a":"{{iffy}}"}']) assert.equal(json(body), "json", body);
});
