import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INJECT_OPCODES,
  draftOpcode,
  nextInjectOpcode,
  offersSendUncompressed,
} from "./inject.js";
import { editableWsPayload, encodeInjectPayload, parseHexBytes } from "./payload.js";
import { decodeBase64Bytes, encodeBase64Bytes } from "../service/bytes.js";

const TEXT = 1;
const BINARY = 2;
const CLOSE = 8;
const PING = 9;
const PONG = 10;
const CONTINUATION = 0;

test("the Inject opcode list is Text, Binary, Close, Ping and Pong", () => {
  assert.deepEqual(
    INJECT_OPCODES.map(({ value, label }) => [value, label]),
    [
      [TEXT, "Text"],
      [BINARY, "Binary"],
      [CLOSE, "Close"],
      [PING, "Ping"],
      [PONG, "Pong"],
    ],
  );
});

test("the cycle-opcode key steps through the offered opcodes and never lands on Continuation", () => {
  const visited = [];
  let opcode = TEXT;
  for (let i = 0; i < 6; i++) {
    opcode = nextInjectOpcode(opcode);
    visited.push(opcode);
  }
  assert.deepEqual(visited, [BINARY, CLOSE, PING, PONG, TEXT, BINARY]);
});

test("the cycle-opcode key moves an unoffered opcode to Text", () => {
  assert.equal(nextInjectOpcode(CONTINUATION), TEXT);
  assert.equal(nextInjectOpcode("2"), CLOSE);
});

test("a draft copied from a message keeps an offered opcode", () => {
  assert.equal(draftOpcode(BINARY), BINARY);
  assert.equal(draftOpcode(PONG), PONG);
});

test("a draft copied from a message whose opcode is no longer offered is Text", () => {
  assert.equal(draftOpcode(CONTINUATION), TEXT);
  assert.equal(draftOpcode(3), TEXT);
  assert.equal(draftOpcode(undefined), TEXT);
});

test("Send uncompressed is offered for text and binary on a deflate connection", () => {
  const connection = { Deflate: { ServerMaxWindowBits: 15, ClientMaxWindowBits: 15 } };
  assert.equal(offersSendUncompressed(connection, TEXT), true);
  assert.equal(offersSendUncompressed(connection, "2"), true);
});

test("Send uncompressed is hidden for Close, Ping and Pong", () => {
  const connection = { Deflate: { ServerMaxWindowBits: 15, ClientMaxWindowBits: 15 } };
  for (const opcode of [CLOSE, PING, PONG]) {
    assert.equal(offersSendUncompressed(connection, opcode), false, `opcode ${opcode}`);
  }
});

test("Send uncompressed is hidden on a connection without deflate", () => {
  assert.equal(offersSendUncompressed({ Deflate: null }, TEXT), false);
  assert.equal(offersSendUncompressed({}, BINARY), false);
  assert.equal(offersSendUncompressed(undefined, TEXT), false);
});

test("editableWsPayload shows non-UTF-8 binary frames as read-only hex and UTF-8 frames as editable text", () => {
  const binary = encodeBase64Bytes(Uint8Array.from([0xde, 0xad, 0xbe, 0xef]));
  assert.deepEqual(editableWsPayload(binary), { text: "de ad be ef", editable: false });

  const utf8 = encodeBase64Bytes(new TextEncoder().encode("hello 世界"));
  assert.deepEqual(editableWsPayload(utf8), { text: "hello 世界", editable: true });
});

test("encodeInjectPayload encodes hex binary payloads and RFC 6455 close frames as wire bytes", () => {
  const binaryB64 = encodeInjectPayload(BINARY, "de ad be ef", { encoding: "hex" });
  assert.deepEqual([...decodeBase64Bytes(binaryB64)], [0xde, 0xad, 0xbe, 0xef]);
  assert.throws(() => parseHexBytes("zz"), /hexadecimal/i);

  const closeWithReason = encodeInjectPayload(CLOSE, "close 1000: bye");
  assert.deepEqual([...decodeBase64Bytes(closeWithReason)], [0x03, 0xe8, 0x62, 0x79, 0x65]);

  const closeCodeOnly = encodeInjectPayload(CLOSE, "close 1001");
  assert.deepEqual([...decodeBase64Bytes(closeCodeOnly)], [0x03, 0xe9]);

  const emptyClose = encodeInjectPayload(CLOSE, "close");
  assert.equal(emptyClose, "");
  assert.equal(decodeBase64Bytes(emptyClose), null);

  assert.throws(() => encodeInjectPayload(CLOSE, "not a code"), /status code/i);
});
