import { test } from "node:test";
import assert from "node:assert/strict";
import { templateBody } from "../armory/templateBody.js";
import { CHECKED, sentBody } from "./sentBody.js";

const http = (body, type = "application/json") => `POST / HTTP/1.1\r\nContent-Type: ${type}\r\n\r\n${body}`;

test("a body that Prettify would leave as it is has no format, so no button", () => {
  for (const read of [sentBody, templateBody]) {
    assert.equal(read(http('{"a":1}')).format, "json");
    for (const body of ['{"a":1}\n{"b":2}', 'null\n{"a":1}', '{"a":1, // x\n"b":2}', '{"a":it\'s}']) assert.equal(read(http(body)).format, null, body);
    assert.equal(read(http("var a=1;", "text/javascript")).format, "js");
    assert.equal(read(http("for(;;);[1]", "text/javascript")).format, null);
  }
  assert.deepEqual(sentBody('{"a":1}', "json"), { from: 0, format: "json" });
  assert.equal(sentBody("1\n2", "json").format, null);
  assert.equal(sentBody("1\n2", null).format, null);
});

test("a length ahead of a template's body can be a marker", () => {
  for (const length of ["12", "@@12@@", "{{len}}", "@@x@@"]) assert.equal(templateBody(http(`${length}\n<a><b/></a>`, "text/xml")).format, null, length);
  assert.equal(templateBody(http("<a>@@1@@\n<b/></a>", "text/xml")).format, "xml");
});

test("a long body isn't read for it", () => {
  const long = `{"a":"${"x".repeat(CHECKED)}"}\n1`;
  for (const read of [sentBody, templateBody]) assert.equal(read(http(long)).format, "json");
  assert.equal(templateBody(http(`{{if .X}}${long}`)).format, null);
});

test("a template's chunk sizes can be markers", () => {
  for (const size of ["f", "@@5@@", "1@@a@@.upper()", "{{len}}", "@@1\n2@@"]) {
    assert.equal(templateBody(`POST / HTTP/1.1\nContent-Type: text/html\nTransfer-Encoding: chunked\n\n${size}\n<div><p>x</p></div>\n0\n\n`).format, null, size);
  }
});
