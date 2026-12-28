import { test } from "node:test";
import assert from "node:assert/strict";
import { scanOnAndroid } from "./androidScan.js";

// Scans with an app whose scanner answers with `detail`.
function scan(detail) {
  const win = new EventTarget();
  const native = {
    scanQr: () => queueMicrotask(() => win.dispatchEvent(new CustomEvent("marasi-qr", { detail }))),
  };
  return scanOnAndroid(native, win);
}

test("a scanned code comes back as its text", async () => {
  assert.equal(await scan({ text: '{"url":"http://10.0.0.5:9000"}' }), '{"url":"http://10.0.0.5:9000"}');
});

test("backing out of the scanner comes back as null", async () => {
  assert.equal(await scan({ cancelled: true }), null);
});

test("without the app's scanner it fails as no-camera", async () => {
  await assert.rejects(scanOnAndroid(null, new EventTarget()), /no-camera/);
});
