import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// The script macOS, iOS, Windows and Android run at document start in every frame.
const script = readFileSync(new URL("../../../resources/frames/webrtc_off.js", import.meta.url), "utf8");

// The globals left in a page that had these, as the web views define them.
function globalsLeft({ framed }) {
  const page = vm.createContext({});
  vm.runInContext("var window = globalThis", page);
  page.top = framed ? {} : vm.runInContext("globalThis", page);
  const names = ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "RTCIceTransport", "Request"];
  for (const name of names) {
    Object.defineProperty(page, name, { value: class {}, configurable: true, writable: true, enumerable: false });
  }
  vm.runInContext(script, page);
  return names.filter((name) => vm.runInContext(`typeof ${name}`, page) !== "undefined");
}

test("a frame loses every WebRTC constructor and the app's own page keeps them", () => {
  assert.deepEqual(globalsLeft({ framed: true }), ["Request"]);
  assert.equal(globalsLeft({ framed: false }).length, 5);
});
