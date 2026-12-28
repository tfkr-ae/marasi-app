// The app's gestures inside an interface on a phone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writable } from "svelte/store";
import { openInterface } from "./testKit.js";

async function open(t, { mobile = true, ...given } = {}) {
  let opened = 0;
  const kit = await openInterface({ app: { touch: { mobile: writable(mobile), openMenu: () => opened++ } }, ...given });
  t.after(kit.close);
  await kit.marasi.ready();
  // The swipe has a port of its own.
  const settled = async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  return { kit, touch: (...args) => kit.win.touch(...args), opened: () => opened, settled };
}

test("two fingers swiped down open the app's menu once, as they lift", async (t) => {
  const { touch, opened, settled } = await open(t);
  touch("touchstart", [100, 100]);
  assert.equal(touch("touchmove", [250, 250]), true);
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

test("a faked swipe, or one while it is hidden, opens nothing", async (t) => {
  for (const [given, trusted] of [[{}, false], [{ isShown: () => false }, true]]) {
    const { touch, opened, settled } = await open(t, given);
    touch("touchstart", [100, 100], trusted);
    touch("touchmove", [250, 250], trusted);
    touch("touchend", [], trusted);
    await settled();
    assert.equal(opened(), 0);
  }
});

test("off a phone, two fingers are the interface's own", async (t) => {
  const { touch, opened, settled } = await open(t, { mobile: false });
  touch("touchstart", [100, 100]);
  assert.equal(touch("touchmove", [250, 250]), false);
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
