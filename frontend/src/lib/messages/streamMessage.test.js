import { test } from "node:test";
import assert from "node:assert/strict";
import { codecOf, detailOf, editableText, injectDraftOf, messageChips, messagePreview, messageSize, pairTrailers, sentFormat } from "./streamMessage.js";

const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const msg = (overrides = {}) => ({
  ID: "m1",
  Direction: "response",
  Framing: "grpc",
  Flags: 0,
  Payload: "",
  Compressed: false,
  Metadata: {},
  PayloadTruncated: false,
  ...overrides,
});

// A protobuf ChatMessage { seq: 1, sender: "server", text: "echo: hi" }.
const proto = [0x08, 0x01, 0x12, 0x06, ...Buffer.from("server"), 0x1a, 0x08, ...Buffer.from("echo: hi")];

test("a gRPC-Web trailer message and a Connect end of stream are labelled, and show their payload as text", () => {
  const trailers = "grpc-status: 0\r\ngrpc-message: ok\r\n";
  const web = msg({ Framing: "grpc-web", Flags: 128, Payload: b64(Buffer.from(trailers)) });
  assert.deepEqual(messageChips(web).map((c) => c.label), ["Trailers"]);
  assert.equal(messagePreview(web), "grpc-status: 0 grpc-message: ok");
  // The text form Marasi gives such a message is a meaningless hex literal.
  assert.deepEqual(detailOf(web, { Text: "`677270`", Payload: web.Payload }, "text"), {
    text: trailers,
    language: null,
    note: "",
  });

  const connect = msg({ Framing: "connect", Flags: 2, Payload: b64(Buffer.from("{}")) });
  assert.deepEqual(messageChips(connect).map((c) => c.label), ["End of stream"]);
  assert.equal(detailOf(connect, { Text: "`7b7d`", Payload: connect.Payload }, "text").text, "{}");
});

test("a protobuf message shows its text form, highlighted as protobuf, or as JSON for a +json codec", () => {
  const m = msg({ Payload: b64(proto) });
  assert.deepEqual(detailOf(m, { Text: '1:VARINT 1\n2:LEN {"server"}', Payload: m.Payload }, "text"), {
    text: '1:VARINT 1\n2:LEN {"server"}',
    language: "protobuf",
    note: "",
    format: null,
  });
  assert.equal(detailOf(m, { Text: '{"seq":1}', Payload: m.Payload }, "text").language, "json");
  assert.equal(messagePreview(m), "server · echo: hi");
});

test("the codec a content type names decides the highlighting; the text decides only when it names none", () => {
  assert.equal(codecOf("application/grpc"), "proto");
  assert.equal(codecOf("application/grpc+proto"), "proto");
  assert.equal(codecOf("application/grpc-web+json; charset=utf-8"), "json");
  assert.equal(codecOf("Application/Connect+JSON"), "json");
  assert.equal(codecOf(""), null);
  assert.equal(codecOf("text/event-stream"), null);

  const m = msg({ Payload: b64(proto) });
  // A protobuf text form that happens to parse as JSON stays protobuf under a proto codec.
  assert.equal(detailOf(m, { Text: "[1]", Payload: m.Payload }, "text", "proto").language, "protobuf");
  // A +json message whose text isn't an object or array is still JSON.
  assert.equal(detailOf(m, { Text: '"hi"', Payload: m.Payload }, "text", "json").language, "json");
  // Unknown codec: the text decides.
  assert.equal(detailOf(m, { Text: "[1]", Payload: m.Payload }, "text", null).language, "json");

  assert.equal(editableText({ Text: "[1]" }, "proto").language, "protobuf");
  assert.equal(editableText({ Text: '"hi"' }, "json").language, "json");
  assert.equal(editableText({ Text: "[1]" }).language, "json");
});

test("a message with no text form shows as UTF-8 text, or read-only hex when it isn't text", () => {
  const sse = msg({ Framing: "sse", Flags: null, Payload: b64(Buffer.from("data: hello\n\n")) });
  assert.deepEqual(detailOf(sse, { Text: null, Payload: sse.Payload }, "text"), {
    text: "data: hello\n\n",
    language: null,
    note: "",
    format: null,
  });
  const binary = msg({ Payload: b64([0xff, 0x00, 0x10]) });
  assert.deepEqual(detailOf(binary, { Text: null, Payload: binary.Payload }, "text"), {
    text: "ff 00 10",
    language: null,
    note: "No text form; shown as hex",
  });
  // Raw shows the payload's bytes, as hex when they aren't text, with no note.
  const raw = detailOf(msg({ Payload: b64(proto) }), { Text: "1:VARINT 1", Payload: b64(proto) }, "raw");
  assert.equal(raw.text.startsWith("08 01 12 06"), true);
  assert.equal(raw.note, "");
});

test("a payload the event left out is marked, and once read in full says so", () => {
  const m = msg({ PayloadTruncated: true });
  assert.equal(messageSize(m), "> 64 KB");
  assert.equal(messagePreview(m), "Select to load the payload");
  // Once read in full, the row shows it.
  const read = msg({ PayloadTruncated: true, Payload: b64(Buffer.from("y".repeat(70_000))) });
  assert.equal(messageSize(read), "68.4 KB");
  assert.match(messagePreview(read), /^y{160}…$/);
  assert.ok(messageChips(m).some((c) => c.label === "Large"));
  assert.equal(detailOf(m, undefined, "text").note, "Loading the full payload…");
  const whole = b64(Buffer.from("x".repeat(70_000)));
  assert.equal(detailOf(m, { Text: null, Payload: whole, Full: true }, "text").note, "Full payload loaded: too large for the live event");
  assert.equal(messageSize(msg({ Payload: b64(proto) })), "20 B");
});

test("rows are marked injected, edited, held, dropped, compressed, too large or cut short", () => {
  const labels = (metadata, extra = {}) => messageChips(msg({ Metadata: metadata, ...extra })).map((c) => c.label);
  assert.deepEqual(labels({ injected: true }), ["Injected"]);
  assert.deepEqual(labels({ intercepted: true, edited: true }), ["Edited"]);
  assert.deepEqual(labels({ intercepted: true }), ["Intercepted"]);
  assert.deepEqual(labels({ intercepted: true, dropped: true }), ["Dropped"]);
  assert.deepEqual(labels({ encoding: "gzip" }, { Compressed: true }), ["gzip"]);
  assert.deepEqual(labels({ too_large: true, size_seen: 10 }), ["Too large"]);
  assert.deepEqual(labels({ cut_short: true }), ["Cut short"]);
});

test("a gRPC-Web or Connect pair's trailers come from its trailer message", () => {
  const messages = [
    msg({ Framing: "grpc-web", Flags: 0, Payload: b64(proto) }),
    msg({ Framing: "grpc-web", Flags: 128, Payload: b64(Buffer.from("grpc-status: 0\r\ngrpc-message: done\r\n")) }),
  ];
  assert.deepEqual(pairTrailers(messages, "response"), [
    { Name: "grpc-status", Value: "0" },
    { Name: "grpc-message", Value: "done" },
  ]);
  assert.deepEqual(pairTrailers(messages, "request"), []);
});

test("Copy to Inject takes the message's direction and its text form, or its UTF-8 text", () => {
  const grpc = msg({ Direction: "request", Payload: b64(proto) });
  assert.deepEqual(injectDraftOf(grpc, { Text: '1:VARINT 1\n2:LEN {"server"}', Payload: grpc.Payload }), {
    direction: "request",
    text: '1:VARINT 1\n2:LEN {"server"}',
  });
  const sse = msg({ Framing: "sse", Flags: null, Payload: b64(Buffer.from("data: hi\n\n")) });
  assert.deepEqual(injectDraftOf(sse, { Text: null, Payload: sse.Payload }), { direction: "response", text: "data: hi\n\n" });
  // Not read yet: the payload the row has.
  assert.deepEqual(injectDraftOf(sse, undefined), { direction: "response", text: "data: hi\n\n" });
});

test("only a message shown as text has a format to prettify it as", () => {
  const json = '{"seq":1}';
  const format = (overrides, detail, view = "text", codec = null) => detailOf(msg(overrides), detail, view, codec).format ?? null;
  assert.equal(format({ Framing: "ndjson", Payload: b64(json) }), "json");
  assert.equal(format({ Framing: "sse", Payload: b64(`data: ${json}`) }), null);
  assert.equal(format({ Payload: b64([0, 1, 2]) }), null, "hex");
  assert.equal(format({ Payload: b64([0, 1, 2]) }, undefined, "raw"), null, "raw hex");
  assert.equal(format({}, { Text: "1:VARINT 1", Payload: b64([8, 1]) }), null, "protobuf");
  assert.equal(format({}, { Text: json, Payload: b64(json) }, "text", "json"), "json");
  assert.equal(format({ Payload: b64(json) }, undefined, "metadata"), null, "metadata");
});

test("only a text form that is JSON is offered Prettify where it will be sent", () => {
  assert.equal(sentFormat("connect", "json"), "json");
  assert.equal(sentFormat("grpc", "json"), "json");
  assert.equal(sentFormat("grpc", "protobuf"), null);
  for (const framing of ["sse", "ndjson", "", undefined]) assert.equal(sentFormat(framing, "json"), null);
});
