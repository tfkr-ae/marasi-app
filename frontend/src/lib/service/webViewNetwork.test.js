import { test } from "node:test";
import assert from "node:assert/strict";
import { createWebViewNetwork } from "./webViewNetwork.js";

// The app's native side: what it was last told, answered when the test says.
function fakeNative() {
  const told = [];
  const native = { told, failing: false, answers: [], hold: false };
  native.limit = (limit) => {
    told.push(limit);
    if (native.failing) return Promise.reject(new Error("Needs iOS 17 or later"));
    return native.hold ? new Promise((resolve) => native.answers.push(resolve)) : Promise.resolve();
  };
  return native;
}

test("closing leaves only the services the page has called, each with its port", async () => {
  const native = fakeNative();
  const network = createWebViewNetwork(native.limit);
  await network.reach("http://100.64.0.1:9000/dashboard?x=1");
  await network.reach("http://100.64.0.1:9000/events");
  await network.reach("https://marasi.example/");
  assert.deepEqual(native.told.map(({ closed }) => closed), [false], "a page that starts afresh opens what the last one closed");

  await network.close();
  assert.deepEqual(native.told.at(-1), { closed: true, origins: ["http://100.64.0.1:9000", "https://marasi.example:443"] });
  const told = native.told.length;
  await network.close();
  assert.equal(native.told.length, told, "it is closed already");
});

test("once closed, a call to another service waits until its address is let through", async () => {
  const native = fakeNative();
  const network = createWebViewNetwork(native.limit);
  await network.close();
  native.hold = true;
  let sent = false;
  const calls = Promise.all([network.reach("http://box:9000/a"), network.reach("http://box:9000/b")]).then(() => (sent = true));
  await new Promise(setImmediate);
  assert.equal(sent, false);
  assert.deepEqual(native.told.at(-1), { closed: true, origins: ["http://box:9000"] });
  native.answers.forEach((answer) => answer());
  await calls;
});

test("a web view that can't be closed says so each time, and its calls still go out", async () => {
  const native = fakeNative();
  native.failing = true;
  const network = createWebViewNetwork(native.limit);
  await network.reach("http://box:9000/");
  await assert.rejects(network.close(), /Needs iOS 17/);
  await assert.rejects(network.close(), /Needs iOS 17/);
  await network.reach("http://other:9000/");
});
