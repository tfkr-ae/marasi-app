import { test } from "node:test";
import assert from "node:assert/strict";
import { followPlace, holesIn, pathAround } from "./placement.js";

test("a toast's part of the view is a hole, from the view's own corner, and one beside it is none", () => {
  const view = [76, 0, 1076, 700];
  assert.deepEqual(holesIn(view, [[900, 640, 1100, 690], [0, 100, 70, 200], [76, 700, 200, 800]]), [[824, 640, 1000, 690]]);
});

test("the page's colour leaves out the view, but not a toast's part of it", () => {
  assert.equal(pathAround([76, 0, 1076, 700], [[824, 640, 1000, 690]]), "M0 0H99999V99999H0ZM76 0V700H1076V0ZM900 640H1076V690H900Z");
});

test("a view that something covers still follows its element", (t) => {
  class Watcher {
    observe() {}
    disconnect() {}
  }
  const root = { classList: { toggle() {} } };
  const box = { left: 0, top: 0, right: 500, bottom: 400 };
  const frames = [];
  const page = {
    ResizeObserver: Watcher,
    MutationObserver: Watcher,
    window: Object.assign(new EventTarget(), { innerWidth: 500 }),
    document: { documentElement: root, body: { prepend() {} }, createElement: () => ({ style: {} }), querySelector: () => ({}), querySelectorAll: () => [] },
    requestAnimationFrame: (run) => frames.push(run),
    cancelAnimationFrame() {},
  };
  const before = Object.keys(page).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  let place = null;
  t.after(() => {
    place?.stop();
    for (const [name, was] of before) was ? Object.defineProperty(globalThis, name, was) : delete globalThis[name];
  });
  for (const [name, value] of Object.entries(page)) Object.defineProperty(globalThis, name, { value, configurable: true });

  const places = [];
  place = followPlace({ getBoundingClientRect: () => box, closest: () => null }, { place: (now) => places.push(now) });
  place.ready();
  place.show(true);
  // The connection banner takes the top of the page under an open dialog.
  box.top = 32;
  frames.shift()();
  const { y, height, shown } = places.at(-1);
  assert.deepEqual({ y, height, shown }, { y: 32, height: 368, shown: false });
});
