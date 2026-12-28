// The app's gestures inside an interface on a phone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writable } from "svelte/store";
import { openInterface } from "./testKit.js";

async function open(t, { mobile = true, ...given } = {}) {
  let opened = 0;
  const kit = await openInterface({ app: { touch: { mobile: writable(mobile), openMenu: () => opened++ } }, wasUsed: async () => true, ...given });
  t.after(kit.close);
  await kit.marasi.ready();
  const touch = (type, ys) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { touches: ys.map((clientY, i) => ({ clientX: 100 + 60 * i, clientY })) });
    kit.win.dispatchEvent(event);
    return event;
  };
  return { kit, touch, opened: () => opened, settled: () => kit.marasi.log("in order") };
}

test("two fingers swiped down open the app's menu, once they are up", async (t) => {
  const { touch, opened, settled } = await open(t);
  touch("touchstart", [100, 100]);
  assert.equal(touch("touchmove", [250, 250]).defaultPrevented, true);
  touch("touchend", [250]);
  await settled();
  assert.equal(opened(), 0);
  touch("touchend", []);
  await settled();
  assert.equal(opened(), 1);
  // A tap afterwards is only a tap.
  touch("touchstart", [100]);
  touch("touchend", []);
  await settled();
  assert.equal(opened(), 1);
});

test("nothing opens unless the browser says it was used, on screen", async (t) => {
  for (const given of [{ wasUsed: async () => false }, { isShown: () => false }]) {
    const { touch, opened, settled } = await open(t, given);
    touch("touchstart", [100, 100]);
    touch("touchmove", [250, 250]);
    touch("touchend", []);
    await settled();
    assert.equal(opened(), 0);
  }
});

test("off a phone, two fingers are the interface's own", async (t) => {
  const { touch, opened, settled } = await open(t, { mobile: false });
  touch("touchstart", [100, 100]);
  assert.equal(touch("touchmove", [250, 250]).defaultPrevented, false);
  touch("touchend", []);
  await settled();
  assert.equal(opened(), 0);
});

test("the field in use stays in view as the keyboard makes the page shorter", async (t) => {
  const { kit } = await open(t);
  const asked = [];
  kit.win.document.activeElement = { tagName: "TEXTAREA", scrollIntoView: (how) => asked.push(how) };
  kit.win.dispatchEvent(new Event("resize"));
  kit.win.document.activeElement = { tagName: "BODY", scrollIntoView: () => asked.push("body") };
  kit.win.dispatchEvent(new Event("resize"));
  assert.deepEqual(asked, [{ block: "nearest" }]);
});
