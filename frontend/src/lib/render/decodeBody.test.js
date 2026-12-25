import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { cpuMs } from "../testTime.js";
import { decompressBounded } from "./brotli/decode.js";
import { decodeResponseBody, MAX_DECODED_BYTES } from "./decodeBody.js";

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

test("decodeResponseBody decodes gzip, x-gzip, zlib deflate, raw deflate, br, zstd, and identity", async () => {
  const sample = enc("<!doctype html><html><body>Hello compressed world!</body></html>");
  const gz = new Uint8Array(zlib.gzipSync(sample));
  const cases = [
    ["gzip", gz],
    ["x-gzip", gz],
    ["deflate", new Uint8Array(zlib.deflateSync(sample))],
    ["deflate", new Uint8Array(zlib.deflateRawSync(sample))],
    ["br", new Uint8Array(zlib.brotliCompressSync(sample))],
    ["zstd", new Uint8Array(zlib.zstdCompressSync(sample))],
    ["identity", sample],
  ];
  for (const [coding, bytes] of cases) {
    const res = await decodeResponseBody(bytes, [coding]);
    assert.equal(res.ok, true, coding);
    assert.equal(dec(res.bytes), dec(sample), coding);
  }
});

test("decodeResponseBody unwraps chained encodings in reverse order (gzip then br)", async () => {
  const sample = enc("<p>Chained encoding payload</p>");
  const step1 = zlib.gzipSync(sample);
  const step2 = new Uint8Array(zlib.brotliCompressSync(step1));
  const res = await decodeResponseBody(step2, ["gzip", "br"]);
  assert.equal(res.ok, true);
  assert.equal(dec(res.bytes), dec(sample));
});

test("decodeResponseBody rejects decompression bombs exceeding maxBytes without throwing", async () => {
  const big = new Uint8Array(256 * 1024); // 256 KiB of zeros
  const cap = 64 * 1024;
  const bombs = [
    ["gzip", new Uint8Array(zlib.gzipSync(big))],
    ["br", new Uint8Array(zlib.brotliCompressSync(big))],
    ["zstd", new Uint8Array(zlib.zstdCompressSync(big))],
  ];
  for (const [coding, bytes] of bombs) {
    const res = await decodeResponseBody(bytes, [coding], { maxBytes: cap });
    assert.equal(res.ok, false, coding);
    assert.equal(res.reason, "too-large", coding);
    assert.equal(res.coding, coding);
  }

  // A 64 MiB Brotli bomb must abort at the cap before decompressing the whole payload.
  const hugeBrBomb = new Uint8Array(
    zlib.brotliCompressSync(new Uint8Array(64 * 1024 * 1024), {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 },
    }),
  );
  const resHugeBr = await decodeResponseBody(hugeBrBomb, ["br"], { maxBytes: cap });
  assert.equal(resHugeBr.ok, false);
  assert.equal(resHugeBr.reason, "too-large");
  assert.equal(resHugeBr.coding, "br");
  const elapsedCpu = cpuMs(() => {
    assert.throws(() => decompressBounded(hugeBrBomb, cap), /Output buffer is not large enough/);
  });
  assert.ok(elapsedCpu < 50, `expected Brotli bomb to abort immediately, took ${elapsedCpu.toFixed(1)} ms CPU`);

  assert.equal(MAX_DECODED_BYTES, 10 * 1024 * 1024);
});

test("decodeResponseBody returns structured errors for corrupt streams and unknown encodings", async () => {
  const corruptByCoding = {
    gzip: Uint8Array.from([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01]),
    deflate: Uint8Array.from([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01]),
    // Truncated real brotli stream triggers a decode error
    br: new Uint8Array(zlib.brotliCompressSync(enc("hello brotli world ".repeat(40)))).subarray(0, 8),
    zstd: Uint8Array.from([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01]),
  };
  for (const [coding, garbage] of Object.entries(corruptByCoding)) {
    const res = await decodeResponseBody(garbage, [coding]);
    assert.equal(res.ok, false, coding);
    assert.equal(res.reason, "corrupt", coding);
    assert.equal(res.coding, coding);
  }

  const unknown = await decodeResponseBody(enc("hello"), ["lzma"]);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.reason, "unsupported-encoding");
  assert.equal(unknown.coding, "lzma");
});
