import { test } from "node:test";
import assert from "node:assert/strict";
import { messageBody } from "../httpHighlight.js";
import { compact, prettify, prettifyToSend } from "./formatters.js";
import { inChunks, inChunksAt } from "./framing.js";

const BODIES = {
  "application/json": '{"a":1,"b":[2]}',
  "text/html": "<html><body><div><p>x</p></div></body></html>",
  "application/xml": "<a><b>1</b><c/></a>",
  "text/javascript": "var a=1;function f(){return a}",
  "text/css": "a{color:red}b{top:0}",
};
const message = (type, body, ...fields) => ["HTTP/1.1 200 OK", `Content-Type: ${type}`, ...fields, "", body].join("\r\n");
const size = (body) => body.length.toString(16);

/** The message as `change` leaves it. */
function run(text, change) {
  const { from, format } = messageBody(text);
  return text.slice(0, from) + change(text.slice(from), format);
}

test("a body still in chunks has no format, so nothing prettifies it", () => {
  for (const [type, body] of Object.entries(BODIES)) {
    const n = size(body);
    for (const chunks of [
      `${n}\r\n${body}\r\n0\r\n\r\n`,
      `${n}\r\n${body}\r\n${n}\r\n${body}\r\n0\r\n\r\n`,
      `${n.toUpperCase()};name="v";x\r\n${body}\r\n0;last\r\nX-Trailer: 1\r\n\r\n`,
      `000${n} \t\r\n${body}`,
      // Sizes that are wrong, or not quite sizes, and bare line feeds.
      `3\r\n${body}\r\n0\r\n\r\n`,
      `0x${n}\r\n${body}\r\n0\r\n\r\n`,
      `\r\n${n}\r\n${body}\r\n0\r\n\r\n`,
      `${n}\n${body}\n0\n\n`,
      `0\r\n\r\nGET /admin HTTP/1.1\r\nX: ${body}`,
      // Only the last chunk is left.
      `${body}\r\n0\r\n\r\n`,
    ]) {
      for (const field of ["Transfer-Encoding: chunked", "transfer-encoding: gzip, Chunked", "Transfer-Encoding : xchunked", "Transfer-Encoding:\r\n chunked"]) {
        const text = message(type, chunks, field);
        assert.equal(messageBody(text).format, null, JSON.stringify(text));
        assert.equal(messageBody(text).chunked, true);
        for (const change of [prettify, prettifyToSend, compact]) assert.equal(run(text, change), text);
      }
    }
  }
});

test("a decoded body that kept its Transfer-Encoding is prettified", () => {
  for (const [type, body] of Object.entries(BODIES)) {
    const plain = message(type, body);
    const text = message(type, body, "Transfer-Encoding: chunked");
    for (const change of [prettify, prettifyToSend]) {
      assert.notEqual(run(text, change), text, type);
      assert.equal(run(text, change).split("\r\n\r\n")[1], run(plain, change).split("\r\n\r\n")[1]);
    }
  }
});

test("a multipart body has no format, whatever it starts with", () => {
  for (const start of ["--b\r\nContent-Type: application/json\r\n\r\n", ""]) {
    for (const body of Object.values(BODIES)) assert.equal(messageBody(message("multipart/mixed; boundary=b", `${start}${body}\r\n--b--\r\n`)).format, null);
  }
});

test("a text to send keeps a body with framing or another message in it as it is", () => {
  for (const [type, body] of Object.entries(BODIES)) {
    for (const framed of [
      `--b\r\nContent-Type: ${type}\r\n\r\n${body}\r\n--b--\r\n`,
      `${body.length}\n${body}`,
      // In chunks, without the field that says so.
      `1e\r\n${body}`,
      `${body}\r\n0\r\n\r\n`,
      `${body}GET /admin HTTP/1.1\r\nHost:  a\r\nX: `,
      `${body}\r\n\r\nPOST /admin HTTP/2\r\n\r\n${body}`,
      `${body}\r\nHTTP/1.1 200 OK\r\n\r\n${body}`,
    ]) assert.equal(run(message(type, framed), prettifyToSend), message(type, framed));
    if (type === "application/json") continue;
    assert.equal(run(message(type, `)]}'\n${body}`), prettifyToSend), message(type, `)]}'\n${body}`));
  }
  for (const guard of ["for(;;);", "while(1);", "while (true);", "throw 1; ", "{}&&"]) {
    const text = message("text/javascript", `${guard}{"a":1,"b":[2]}`);
    assert.equal(run(text, prettifyToSend), text);
  }
});

test("inChunksAt matches inChunks for small and multi-KB bodies without copying the whole body", () => {
  const filler = "x".repeat(16384);
  const cases = [
    message("application/json", `4000\r\n${filler}\r\n0\r\n\r\n`, "Transfer-Encoding: chunked"),
    message("application/json", `${filler}\r\n0\r\n\r\n`, "Transfer-Encoding: chunked"),
    message("application/json", `{"big":"${filler}"}`, "Transfer-Encoding: chunked"),
    message("application/json", `4000\r\n${filler}\r\n0\r\n\r\n`),
  ];
  for (const text of cases) {
    const from = text.indexOf("\r\n\r\n") + 4;
    assert.equal(inChunksAt(text, from), inChunks(text.slice(0, from), text.slice(from)));
  }
});
