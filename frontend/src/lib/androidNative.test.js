import { test } from "node:test";
import assert from "node:assert/strict";
import { connectAndroid } from "./androidNative.js";

// The listener's page side, as androidx.webkit injects it: postMessage takes
// a string, and an answer arrives at onmessage as an event with string data.
function fakeListener() {
  const sent = [];
  const port = { postMessage: (message) => sent.push(message), onmessage: null };
  return { port, sent, answer: (data) => port.onmessage({ data }) };
}

function callOn(native, ...args) {
  return native.transport("client-1").call(...args);
}

test("a runtime call goes out as its kind, id and payload, and its answer settles it", async () => {
  const { port, sent, answer } = fakeListener();
  const call = callOn(connectAndroid(port), 0, 7, "main", { path: "a\nb" });

  const [kind, id, ...payload] = sent[0].split("\n");
  assert.equal(kind, "call");
  assert.deepEqual(JSON.parse(payload.join("\n")), {
    object: 0,
    method: 7,
    windowName: "main",
    args: { path: "a\nb" },
    clientId: "client-1",
  });

  answer(`{"id":"${id}","response":{"ok":true,"data":{"name":"scratchpad"}}}`);
  assert.deepEqual(await call, { name: "scratchpad" });
});

test("answers settle their own call in any order, text and failures included", async () => {
  const { port, sent, answer } = fakeListener();
  const native = connectAndroid(port);
  const text = callOn(native, 0, 1, "", null);
  const failed = callOn(native, 0, 2, "", null);
  const [textId, failedId] = sent.map((message) => message.split("\n")[1]);

  answer(`{"id":"${failedId}","response":{"ok":false,"error":"no such project"}}`);
  answer(`{"id":"unknown","response":{"ok":true,"data":1}}`);
  answer(`{"id":"${textId}","response":{"ok":true,"text":"android"}}`);

  await assert.rejects(failed, { message: "no such project" });
  assert.equal(await text, "android");
});

test("a call whose message can't be sent fails", async () => {
  const native = connectAndroid({ postMessage: () => { throw new Error("gone"); } });
  await assert.rejects(callOn(native, 0, 1, "", null), /gone/);
});

test("the app's own requests go out as one message each", () => {
  const { port, sent } = fakeListener();
  const native = connectAndroid(port);
  native.send("wails:runtime:ready");
  native.scanQr();
  native.setLightBars(true);
  native.setLightBars(false);
  assert.deepEqual(sent, ["message\nwails:runtime:ready", "scanQr", "setLightBars\ntrue", "setLightBars\nfalse"]);
});

test("without the listener there is no Android app", () => {
  assert.equal(connectAndroid(undefined), null);
});

test("an interface view forwards text, failure, and renderer termination once and stops sending after termination", () => {
  const { port, sent, answer } = fakeListener();
  const views = connectAndroid(port).views();
  const heard = [];
  const failed = [];
  let terminated = 0;

  const view = views.open({
    id: "v1",
    page: "<html></html>",
    hear: (text) => heard.push(text),
    fail: (why) => failed.push(why),
    terminated: () => terminated++,
  });

  answer('{"view":"v1","text":"up"}');
  answer('{"view":"v1","terminated":true}');
  // Subsequent messages and calls after termination are ignored cleanly.
  answer('{"view":"v1","text":"late"}');
  answer('{"view":"v1","terminated":true}');
  const sentBefore = sent.length;
  view.say("hello");
  view.close();

  assert.deepEqual(heard, ["up"]);
  assert.deepEqual(failed, []);
  assert.equal(terminated, 1);
  assert.equal(sent.length, sentBefore);
});
