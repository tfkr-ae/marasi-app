import { test } from "node:test";
import assert from "node:assert/strict";
import { withContentLength } from "./contentLength.js";

const head = (...lines) => ["POST / HTTP/1.1", "Host: x", ...lines, "", ""].join("\r\n");
const BEFORE = '{"n":"é"}'; // 10 bytes, 9 characters
const AFTER = '{\n  "n": "é"\n}'; // 15 bytes

test("a right length becomes the new body's, in bytes, and only its digits change", () => {
  assert.equal(withContentLength(head("Content-Length: 10"), BEFORE, AFTER), head("Content-Length: 15"));
  assert.equal(withContentLength(head("cOnTent-length:\t10 \t", "A: 10"), BEFORE, AFTER), head("cOnTent-length:\t15 \t", "A: 10"));
  assert.equal(withContentLength("HTTP/2 200\ncontent-length: 10\n\n", BEFORE, AFTER), "HTTP/2 200\ncontent-length: 15\n\n");
});

test("a wrong, repeated or malformed length, or one beside Transfer-Encoding, stays, and none is added", () => {
  for (const lines of [
    ["Content-Length: 9"],
    ["Content-Length: 010"],
    ["Content-Length: +10"],
    ["Content-Length: 10, 10"],
    ["Content-Length : 10"],
    ["Content-Length: 10", "content-length: 10"],
    ["Content-Length: 10", "Content-Length : 3"],
    ["Content-Length: 10", " 5"],
    ["Content-Length: 10", "Transfer-Encoding: chunked"],
    ["Transfer-Encoding : x", "Content-Length: 10"],
    ["X: a\rContent-Length: 4", "Content-Length: 10"],
    ["X-Content-Length: 10"],
    [],
  ]) {
    assert.equal(withContentLength(head(...lines), BEFORE, AFTER), head(...lines), lines.join(" | "));
  }
  assert.equal(withContentLength("", BEFORE, AFTER), "");
});
