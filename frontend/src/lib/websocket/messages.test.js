// Message presentation: flags, payload note, row edge and properties.
// Message literals are shaped like Marasi's domain.WebSocketMessage.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  messageCountHeader,
  messageFlags,
  messageProperties,
  messageRow,
  messageRowNumber,
  payloadFormat,
  payloadNote,
} from "./presentation.js";
import { formatWebSocketPayload } from "./payload.js";
import { decodeUtf8Prefix, trimIncompleteUtf8 } from "../service/bytes.js";

const toBase64 = (text) => Buffer.from(text).toString("base64");

function message(fields = {}) {
  return {
    ID: "0199d0a1-0000-7000-8000-000000000001",
    Direction: "client",
    Opcode: 1,
    Payload: toBase64("hello"),
    IsBinary: false,
    FrameCount: 1,
    Compressed: false,
    Metadata: {},
    ...fields,
  };
}

test("a message with every flag lists them most important first", () => {
  const flags = messageFlags(
    message({
      Metadata: {
        injected: true,
        dropped: true,
        close_error: "close code 1005 must not be sent on the wire",
        incomplete: true,
        inflate_error: "flate: corrupt input before offset 3",
        too_large: true,
        size_seen: 67_108_865,
        generated: true,
      },
    }),
  );
  assert.deepEqual(
    flags.map((flag) => [flag.key, flag.label, flag.tone]),
    [
      ["generated", "Proxy", "warning"],
      ["too_large", "Too large", "error"],
      ["inflate_error", "Corrupt", "error"],
      ["incomplete", "Cut short", "error"],
      ["close_error", "Bad close", "error"],
      ["dropped", "Dropped", "error"],
      ["injected", "Injected", "tertiary"],
    ],
  );
});

test("an ordinary or forwarded message has no flags", () => {
  assert.deepEqual(messageFlags(message()), []);
  assert.deepEqual(messageFlags(message({ Metadata: null })), []);
  // Marasi's interceptor stores dropped: false on a message it forwarded.
  assert.deepEqual(messageFlags(message({ Metadata: { intercepted: true, dropped: false } })), []);
});

test("flag tooltips carry the size seen and the error text", () => {
  const [tooLarge] = messageFlags(message({ Metadata: { too_large: true, size_seen: 67_108_865 } }));
  assert.match(tooLarge.title, /64\.0 MB seen/);
  const [corrupt] = messageFlags(message({ Metadata: { inflate_error: "flate: corrupt input before offset 3" } }));
  assert.match(corrupt.title, /flate: corrupt input before offset 3/);
  const [badClose] = messageFlags(
    message({ Opcode: 8, Metadata: { close_error: "close code 1005 must not be sent on the wire" } }),
  );
  assert.match(badClose.title, /close code 1005 must not be sent on the wire/);
});

test("a row edge is red for a problem, warning for Marasi's close, and none otherwise", () => {
  const cases = [
    [{}, null],
    [{ too_large: true, size_seen: 12 }, "error"],
    [{ inflate_error: "bad" }, "error"],
    [{ incomplete: true }, "error"],
    [{ close_error: "bad" }, "error"],
    [{ dropped: true }, null],
    [{ injected: true }, null],
    [{ generated: true }, "warning"],
    // A problem outranks Marasi's close; dropped never colours the edge.
    [{ generated: true, close_error: "bad" }, "error"],
    [{ generated: true, dropped: true }, "warning"],
    [{ dropped: true, incomplete: true }, "error"],
    [{ injected: true, dropped: true }, null],
  ];
  for (const [metadata, edge] of cases) {
    const row = messageRow(message({ Metadata: metadata }));
    assert.equal(row.edge, edge, JSON.stringify(metadata));
  }
  assert.equal(messageRow(message({ Metadata: { incomplete: true } })).edgeClass, "border-l-2 border-l-error-500");
  assert.equal(messageRow(message({ Metadata: { generated: true } })).edgeClass, "border-l-2 border-l-warning-500");
  assert.equal(messageRow(message()).edgeClass, "border-l-2 border-l-transparent");
});

test("a flagged row's tooltip lists its flags, and a forwarded one still says so", () => {
  const flagged = messageRow(message({ Metadata: { generated: true, too_large: true, size_seen: 2048 } }));
  assert.deepEqual(
    flagged.tooltip.split("\n").map((line) => line.split(":")[0]),
    ["Proxy", "Too large"],
  );
  assert.equal(messageRow(message()).tooltip, "");
  assert.equal(
    messageRow(message({ Metadata: { intercepted: true, dropped: false } })).tooltip,
    "Forwarded intercepted message",
  );
});

test("the payload note says when the payload shown is not the message", () => {
  const cases = [
    [message(), ""],
    [message({ Metadata: { injected: true, dropped: true, generated: true } }), ""],
    // A single over-limit frame keeps nothing.
    [
      message({ Opcode: 2, Payload: "", FrameCount: 0, Metadata: { too_large: true, size_seen: 67_108_865 } }),
      "Payload not kept: the message passed the size limit after 64.0 MB.",
    ],
    // A fragmented one keeps the fragments buffered before the limit.
    [
      message({ Payload: toBase64("123456"), FrameCount: 1, Metadata: { too_large: true, size_seen: 12 } }),
      "Showing only the first 6 B: the message passed the size limit after 12 B.",
    ],
    [
      message({ Compressed: true, Metadata: { inflate_error: "flate: corrupt input before offset 3" } }),
      "Showing the compressed bytes received. Decompression failed: flate: corrupt input before offset 3",
    ],
    [
      message({ Compressed: true, FrameCount: 2, Metadata: { incomplete: true } }),
      "Showing the compressed bytes received: the message ended before its final frame.",
    ],
    [
      message({ FrameCount: 2, Metadata: { incomplete: true } }),
      "Showing what arrived: the message ended before its final frame.",
    ],
  ];
  for (const [msg, note] of cases) {
    assert.equal(payloadNote(msg), note, JSON.stringify(msg.Metadata));
  }
});

test("the properties of an ordinary fragmented, compressed message", () => {
  const big = "x".repeat(3000);
  assert.deepEqual(
    messageProperties(message({ Direction: "server", Payload: toBase64(big), FrameCount: 12, Compressed: true })),
    { type: "text", direction: "server → client", size: "2.9 KB", frames: "12", compressed: "yes" },
  );
  assert.deepEqual(
    messageProperties(message({ Opcode: 2, IsBinary: true, Payload: toBase64("abcdefghij"), FrameCount: 3 })),
    { type: "binary", direction: "client → server", size: "10 B", frames: "3", compressed: "no" },
  );
});

test("a close Marasi sent is marked sent by Marasi in its direction", () => {
  const close = Buffer.from([0x03, 0xf1]).toString("base64");
  const toClient = messageProperties(message({ Direction: "server", Opcode: 8, Payload: close, Metadata: { generated: true } }));
  assert.equal(toClient.type, "close");
  assert.equal(toClient.direction, "server → client (sent by Marasi)");
  const upstream = messageProperties(message({ Direction: "client", Opcode: 8, Payload: close, Metadata: { generated: true } }));
  assert.equal(upstream.direction, "client → server (sent by Marasi)");
});

test("a too-large message shows the size seen, not the bytes kept", () => {
  const props = messageProperties(
    message({ Opcode: 2, Payload: "", FrameCount: 0, Metadata: { too_large: true, size_seen: 67_108_865 } }),
  );
  assert.equal(props.size, "> 64.0 MB");
  assert.equal(props.frames, "0");
  const fragmented = messageProperties(
    message({ Payload: toBase64("123456"), Metadata: { too_large: true, size_seen: 12 } }),
  );
  assert.equal(fragmented.size, "> 12 B");
});

// A message Marasi could not decompress is stored as the compressed bytes
// received, so its size is not the message's size.
test("a corrupt message's size is marked as the compressed size", () => {
  const props = messageProperties(
    message({ Opcode: 2, Payload: toBase64("abcdefghij"), Compressed: true, Metadata: { inflate_error: "flate: corrupt input" } }),
  );
  assert.equal(props.size, "10 B compressed");
});

test("a text message has the format its text is in; hex and a close have none", () => {
  const json = '{"op":"ping"}';
  assert.equal(payloadFormat({ Opcode: 1 }, json), "json");
  assert.equal(payloadFormat({ Opcode: 1 }, "hello"), null);
  assert.equal(payloadFormat({ Opcode: 2 }, "7b 7d"), null);
  assert.equal(payloadFormat({ Opcode: 1, IsBinary: true }, json), null);
  assert.equal(payloadFormat({ Opcode: 8 }, "close 1000: <html></html>"), null);
});

test("truncated UTF-8 prefixes trim trailing split multi-byte runes without U+FFFD", () => {
  // 2-byte é (C3 A9), 3-byte 漢 (E6 BC A2), 4-byte 🚀 (F0 9F 9A 80)
  const twoByteCut = new Uint8Array([0x61, 0xc3]);
  assert.equal(decodeUtf8Prefix(twoByteCut), "a");
  assert.equal(decodeUtf8Prefix(new Uint8Array([0x61, 0xc3, 0xa9])), "aé");

  const threeByteCut1 = new Uint8Array([0x61, 0xe6]);
  const threeByteCut2 = new Uint8Array([0x61, 0xe6, 0xbc]);
  assert.equal(decodeUtf8Prefix(threeByteCut1), "a");
  assert.equal(decodeUtf8Prefix(threeByteCut2), "a");
  assert.equal(decodeUtf8Prefix(new Uint8Array([0x61, 0xe6, 0xbc, 0xa2])), "a漢");

  for (const cut of [
    new Uint8Array([0x61, 0xf0]),
    new Uint8Array([0x61, 0xf0, 0x9f]),
    new Uint8Array([0x61, 0xf0, 0x9f, 0x9a]),
  ]) {
    assert.equal(decodeUtf8Prefix(cut), "a");
  }
  assert.equal(decodeUtf8Prefix(new Uint8Array([0x61, 0xf0, 0x9f, 0x9a, 0x80])), "a🚀");

  // Genuine invalid UTF-8 bytes are not mistaken for a split rune.
  assert.equal(trimIncompleteUtf8(new Uint8Array([0x61, 0xff])).length, 2);
  assert.equal(decodeUtf8Prefix(new Uint8Array([0x61, 0xff])), "a\uFFFD");

  // formatWebSocketPayload on a truncated text prefix cut mid-emoji produces clean ellipsis.
  const b64Cut = Buffer.from([0x68, 0x69, 0xf0, 0x9f]).toString("base64");
  const preview = formatWebSocketPayload(message({ Payload: b64Cut, PayloadTruncated: true, PayloadSize: 1024 }), true);
  assert.equal(preview, "hi…");
  assert.equal(preview.includes("\uFFFD"), false);

  // Binary truncated message shows hex with ellipsis in preview.
  const binPreview = formatWebSocketPayload(
    message({ Opcode: 2, IsBinary: true, Payload: Buffer.from([0xde, 0xad, 0xbe, 0xef]).toString("base64"), PayloadTruncated: true, PayloadSize: 1024 }),
    true,
  );
  assert.equal(binPreview, "de ad be ef …");
});

test("truncated message properties and too_large note use PayloadSize instead of prefix length", () => {
  const props = messageProperties(
    message({ Payload: toBase64("prefix"), PayloadSize: 1048576, PayloadTruncated: true }),
  );
  assert.equal(props.size, "1.0 MB");

  const note = payloadNote(
    message({
      Payload: toBase64("prefix"),
      PayloadSize: 2048,
      PayloadTruncated: true,
      Metadata: { too_large: true, size_seen: 67_108_865 },
    }),
  );
  assert.equal(note, "Showing only the first 2.0 KB: the message passed the size limit after 64.0 MB.");
});

test("messageCountHeader and messageRowNumber use MessageCount before older pages arrive and fall back when null", () => {
  // Known total while older pages are still loading.
  assert.equal(messageCountHeader({ loaded: 500, total: 1200, hasMore: true, loading: true }), "1,200 messages · Loading…");
  assert.equal(messageCountHeader({ loaded: 0, total: 1200, hasMore: true, loading: true }), "1,200 messages · Loading…");
  assert.equal(messageCountHeader({ loaded: 500, total: 1200, hasMore: true, loading: false }), "1,200 messages");
  assert.equal(messageCountHeader({ loaded: 1200, total: 1200, hasMore: false, loading: false }), "1,200 messages");

  // Old Marasi (total: null) keeps N+ and blank-until-page-one behavior.
  assert.equal(messageCountHeader({ loaded: 0, total: null, hasMore: true, loading: true }), "");
  assert.equal(messageCountHeader({ loaded: 500, total: null, hasMore: true, loading: true }), "500+ messages · Loading…");
  assert.equal(messageCountHeader({ loaded: 500, total: null, hasMore: true, loading: false }), "500+ messages");
  assert.equal(messageCountHeader({ loaded: 1200, total: null, hasMore: false, loading: false }), "1,200 messages");

  const newestPage = [{ ID: "m701" }, { ID: "m702" }, { ID: "m703" }];
  // With known total 703 while older 700 messages haven't landed yet, rows number 701..703.
  const partialNums = messageRowNumber({ messages: newestPage, total: 703, hasMore: true, searching: false });
  assert.deepEqual(newestPage.map((m, i) => partialNums(m, i)), [701, 702, 703]);
  // Even sorted descending, each message keeps its true arrival number.
  const desc = [...newestPage].reverse();
  assert.deepEqual(desc.map((m, i) => partialNums(m, i)), [703, 702, 701]);

  // After older pages prepend, m701..m703 keep the exact same numbers.
  const allMsgs = [{ ID: "m700" }, ...newestPage];
  const afterPrepend = messageRowNumber({ messages: allMsgs, total: 703, hasMore: true, searching: false });
  assert.deepEqual(allMsgs.map((m, i) => afterPrepend(m, i)), [700, 701, 702, 703]);

  // Old Marasi (total: null) leaves numbers blank while hasMore is true, then numbers 1..N.
  const oldPartial = messageRowNumber({ messages: newestPage, total: null, hasMore: true, searching: false });
  assert.deepEqual(newestPage.map((m, i) => oldPartial(m, i)), ["", "", ""]);
  const oldDone = messageRowNumber({ messages: newestPage, total: null, hasMore: false, searching: false });
  assert.deepEqual(newestPage.map((m, i) => oldDone(m, i)), [1, 2, 3]);

  // Searching numbers matches 1..M.
  const searchNums = messageRowNumber({ messages: newestPage, total: 703, hasMore: true, searching: true });
  assert.deepEqual([{ ID: "m702" }].map((m, i) => searchNums(m, i)), [1]);
});
