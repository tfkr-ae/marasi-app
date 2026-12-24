import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeBase64Bytes, encodeUtf8 } from "../service/bytes.js";
import { lineDiff } from "./lineDiff.js";
import { createExactPair, EXACT_LIMIT, hexText, rawText } from "./exactText.js";

const bytes = (...parts) => Uint8Array.from(parts.flatMap((part) => (typeof part === "string" ? [...encodeUtf8(part)] : [part])));

test("Raw spells out line endings and control characters, and keeps text as it is", () => {
  assert.equal(rawText(bytes("GET / HTTP/1.1\r\nA: é\n\tb\rc\x00\x7f")), "GET / HTTP/1.1\\r\\n\nA: é\\n\n\\tb\\rc\\x00\\x7f");
});

test("Raw spells out only the bytes that aren't UTF-8", () => {
  assert.equal(rawText(bytes("é", 0xff, "漢", 0xe6, 0xbc, "😀", 0xc0, 0xaf)), "é\\xff漢\\xe6\\xbc😀\\xc0\\xaf");
  // A surrogate and a code point past the last one are no UTF-8 either.
  assert.equal(rawText(bytes(0xed, 0xa0, 0x80)), "\\xed\\xa0\\x80");
  assert.equal(rawText(bytes(0xf4, 0x90, 0x80, 0x80)), "\\xf4\\x90\\x80\\x80");
});

test("Raw spells out characters that don't show, apart from bytes", () => {
  assert.equal(rawText(bytes("\ufeffa\u200bb\u0085")), "\\u{feff}a\\u{200b}b\\u{85}");
});

test("Hex starts a row after each line feed and after 16 bytes, with the readable characters beside it", () => {
  assert.equal(
    hexText(bytes("a\r\n0123456789abcdefgh", 0xff)),
    [
      "61 0d 0a                                         a··",
      "30 31 32 33 34 35 36 37 38 39 61 62 63 64 65 66  0123456789abcdef",
      "67 68 ff                                         gh·",
    ].join("\n"),
  );
});

test("Hex rows on a phone have 8 bytes", () => {
  assert.equal(hexText(bytes("0123456789"), 8), "30 31 32 33 34 35 36 37  01234567\n38 39                    89");
});

const HEAD = "POST /a HTTP/1.1\r\nHost: a.test\r\nX-A: 1\r\n\r\n";
const message = (raw) => ({ Raw: new TextDecoder().decode(raw), StoredBase64: encodeBase64Bytes(raw) });
const changedLines = ({ a, b }) => lineDiff(a, b).changedLines;

test("an inserted byte changes one line, in Raw and in Hex", () => {
  const a = message(bytes(HEAD, "one\ntwo\n"));
  const b = message(bytes(HEAD.replace("a.test", "a.xtest"), "one\ntwo\n"));
  assert.equal(changedLines(createExactPair()(a, b, "raw")), 1);
  assert.equal(changedLines(createExactPair()(a, b, "hex")), 1);
});

test("a missing \\r changes one line, in Raw and in Hex", () => {
  const a = message(bytes(HEAD));
  const b = message(bytes(HEAD.replace("X-A: 1\r\n", "X-A: 1\n")));
  assert.equal(changedLines(createExactPair()(a, b, "raw")), 1);
  assert.equal(changedLines(createExactPair()(a, b, "hex")), 1);
});

test("a request is read from its stored bytes, a response from its own, and either from its text without them", () => {
  const request = { Raw: "\ufffd", StoredBase64: encodeBase64Bytes(bytes(0xfe)) };
  const response = { Raw: "\ufffd", RawBytes: bytes(0xff) };
  assert.equal(createExactPair()(request, response, "raw").a, "\\xfe");
  assert.equal(createExactPair()(request, response, "raw").b, "\\xff");
  assert.equal(createExactPair()({ Raw: "é" }, { Raw: "", RawBytes: null }, "hex").a, "c3 a9                                            ··");
});

test("texts that read the same are told apart by their bytes", () => {
  const a = message(bytes("x", 0xff));
  const b = message(bytes("x", 0xfe));
  assert.equal(a.Raw, b.Raw);
  assert.equal(createExactPair()(a, b, "http").bytesDiffer, true);
  assert.equal(createExactPair()(a, message(bytes("x", 0xff)), "http").bytesDiffer, false);
});

test("bytes that Raw spells as the other side's text still differ", () => {
  const pair = createExactPair()(message(bytes("a\r")), message(bytes("a\\r")), "raw");
  assert.equal(pair.a, pair.b);
  assert.equal(pair.bytesDiffer, true);
});

test("Raw and Hex stop at the first 256 KB, inside a character too, and say so", () => {
  assert.equal(EXACT_LIMIT, 262144);
  const long = message(bytes("x".repeat(262143), "é"));
  const short = message(bytes("x".repeat(262143)));
  const pair = createExactPair()(long, short, "raw");
  assert.equal(pair.cut, true);
  assert.equal(pair.a, "x".repeat(262143) + "\\xc3");
  assert.equal(createExactPair()(short, short, "raw").cut, false);
  assert.equal(createExactPair()(long, short, "hex").a.split("\n").length, 262144 / 16);
  assert.equal(createExactPair()(long, short, "http").cut, false);
});

test("past the limit, Raw and Hex answer for what they show and HTTP for all of it", () => {
  const same = "x".repeat(262144);
  const [a, b] = [message(bytes(same, 0xff)), message(bytes(same, 0xfe))];
  assert.equal(createExactPair()(a, b, "http").bytesDiffer, true);
  assert.equal(createExactPair()(a, b, "raw").bytesDiffer, false);
});

test("the same two messages aren't read again", () => {
  const pair = createExactPair();
  const [a, b] = [message(bytes("a")), message(bytes("b"))];
  const first = pair(a, b, "raw", 16);
  assert.equal(pair(a, b, "raw", 16), first);
  assert.equal(pair(b, a, "raw", 16).a, "b");
});

test("a side without a message is empty", () => {
  const pair = createExactPair()(message(bytes("a")), null, "raw");
  assert.deepEqual([pair.a, pair.b, pair.bytesDiffer], ["a", "", true]);
});
