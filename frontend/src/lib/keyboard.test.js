import { test } from "node:test";
import assert from "node:assert/strict";
import { followKeyboard, keyboardOf } from "./keyboard.js";

// Measured on an iPhone 18 Pro, iOS 27.2.
test("the keyboard's height counts from the page's bottom to where iOS says the visible page ends, and its scroll from the top", () => {
  // Upright, the keyboard starts at 546, and the field bar over it at 490.
  assert.deepEqual(keyboardOf({ height: 482, offsetTop: 0 }, 874), { up: true, height: 392, scroll: 0 });
  // iOS slid the page up to show the field: less of its bottom is covered.
  assert.deepEqual(keyboardOf({ height: 482, offsetTop: 358 }, 874), { up: true, height: 34, scroll: 358 });
  // On its side there is little room: all that is visible is used.
  assert.deepEqual(keyboardOf({ height: 114, offsetTop: 60 }, 402), { up: true, height: 228, scroll: 60 });
  assert.deepEqual(keyboardOf({ height: 114, offsetTop: 288 }, 402), { up: true, height: 0, scroll: 288 });
  // No keyboard, only a hardware one's bar.
  assert.deepEqual(keyboardOf({ height: 810, offsetTop: 0 }, 874), { up: false, height: 0, scroll: 0 });
});

test("a modal's field comes into view as the keyboard rises, also when iOS slid the page by all of it", () => {
  const values = {};
  let changed;
  let shown = 0;
  const viewport = Object.assign(new EventTarget(), { height: 402, offsetTop: 0 });
  const root = { clientHeight: 402, style: { getPropertyValue: (name) => values[name] ?? "", setProperty: (name, value) => ((values[name] = value), changed()), removeProperty: (name) => delete values[name] } };
  const win = {
    document: { documentElement: root, activeElement: { closest: () => ({}), scrollIntoView: () => shown++ } },
    visualViewport: viewport,
    innerHeight: 402,
    MutationObserver: class {
      constructor(run) {
        changed = run;
      }
      observe() {}
      disconnect() {}
    },
  };
  const stop = followKeyboard("ios", win);
  viewport.dispatchEvent(new Event("scroll"));
  assert.equal(shown, 0);
  Object.assign(viewport, { height: 114, offsetTop: 288 });
  viewport.dispatchEvent(new Event("resize"));
  assert.deepEqual([shown, values["--keyboard-height"], values["--keyboard-scroll"]], [1, "0px", "288px"]);
  stop();
  assert.deepEqual(values, {});
});
