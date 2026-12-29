import { test } from "node:test";
import assert from "node:assert/strict";
import { COVERS, followPlace, holesIn, OVER, pathAround } from "./placement.js";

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

test("OVER includes .cm-tooltip so floating CodeMirror popups punch holes over native views", () => {
  assert.match(OVER, /\.cm-tooltip\b/);

  let nowMs = 0;
  let nextFrame = 1;
  const frames = new Map();
  const resizeObservers = [];
  const winListeners = new Map();

  class FakeResizeObserver {
    constructor(cb) {
      this.cb = cb;
      this.observed = new Set();
      resizeObservers.push(this);
    }
    observe(el) {
      if (el) this.observed.add(el);
    }
    unobserve(el) {
      this.observed.delete(el);
    }
    disconnect() {
      this.observed.clear();
    }
    trigger() {
      this.cb();
    }
  }
  class FakeMutationObserver {
    observe() {}
    disconnect() {}
  }

  const tooltip = { getBoundingClientRect: () => ({ left: 480, top: 120, right: 700, bottom: 260 }) };
  const railEl = {
    rect: { left: 76, top: 0, right: 1076, bottom: 700 },
    parentElement: {},
    getBoundingClientRect() {
      return this.rect;
    },
    closest: () => null,
  };
  const slotEl = {
    rect: { left: 500, top: 60, right: 1050, bottom: 640 },
    parentElement: {},
    getBoundingClientRect() {
      return this.rect;
    },
    closest: () => null,
  };

  const placements = [];
  const classes = new Set();
  const env = {
    doc: {
      documentElement: { classList: { toggle: (n, f) => (f ? classes.add(n) : classes.delete(n)) } },
      body: { prepend() {} },
      createElement: () => ({ className: "", style: {} }),
      querySelector: () => null,
      querySelectorAll: (sel) => (sel === OVER ? [tooltip] : []),
    },
    win: {
      innerWidth: 1200,
      visualViewport: null,
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        winListeners.get(type)?.delete(fn);
      },
    },
    ResizeObserver: FakeResizeObserver,
    MutationObserver: FakeMutationObserver,
    requestAnimationFrame: (cb) => {
      const id = nextFrame++;
      frames.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    now: () => nowMs,
  };

  const stepFrame = (dt = 16) => {
    nowMs += dt;
    const pending = [...frames.entries()];
    frames.clear();
    for (const [, cb] of pending) cb(nowMs);
  };

  const place = followPlace(railEl, { place: (p) => placements.push(p) }, { env });
  place.ready();
  place.show(true);

  // Switch to the Workshop preview slot and verify tooltip hole is relative to the slot.
  place.target(slotEl);
  stepFrame(16);
  const inSlot = placements.at(-1);
  assert.equal(inSlot.x, 500);
  assert.equal(inSlot.y, 60);
  assert.equal(inSlot.width, 550);
  assert.equal(inSlot.height, 580);
  assert.deepEqual(inSlot.holes, [[0, 60, 200, 200]]);

  // Resizing the preview slot updates smoothly on the next rAF tick.
  slotEl.rect = { left: 540, top: 60, right: 1050, bottom: 640 };
  resizeObservers[0].trigger();
  stepFrame(16);
  const resized = placements.at(-1);
  assert.equal(resized.x, 540);
  assert.equal(resized.width, 510);
  assert.deepEqual(resized.holes, [[0, 60, 160, 200]]);

  place.stop();
});

test("COVERS includes .lp-dock.dock-pull so in-flight mobile dock swipes hide native views", () => {
  assert.match(COVERS, /\.lp-dock\.dock-pull\b/);

  let nowMs = 0;
  let nextFrame = 1;
  const frames = new Map();
  let dockPulling = false;
  let mutationCb = null;
  let coveredCalls = 0;
  let uncoveredCalls = 0;

  class FakeResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  class FakeMutationObserver {
    constructor(cb) {
      mutationCb = cb;
    }
    observe() {}
    disconnect() {}
  }

  const slotEl = {
    rect: { left: 44, top: 60, right: 390, bottom: 700 },
    parentElement: {},
    getBoundingClientRect() {
      return this.rect;
    },
    closest: () => null,
  };
  const placements = [];
  const docEl = { classList: { toggle() {} } };
  const env = {
    doc: {
      documentElement: docEl,
      body: { prepend() {} },
      createElement: () => ({ className: "", style: {} }),
      querySelector: (sel) => (sel === COVERS && dockPulling ? {} : null),
      querySelectorAll: () => [],
    },
    win: {
      innerWidth: 390,
      visualViewport: null,
      addEventListener() {},
      removeEventListener() {},
    },
    ResizeObserver: FakeResizeObserver,
    MutationObserver: FakeMutationObserver,
    requestAnimationFrame: (cb) => {
      const id = nextFrame++;
      frames.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    now: () => nowMs,
  };

  const stepFrame = () => {
    nowMs += 16;
    const pending = [...frames.entries()];
    frames.clear();
    for (const [, cb] of pending) cb(nowMs);
  };

  const place = followPlace(
    slotEl,
    { place: (p) => placements.push(p) },
    {
      onCover: () => coveredCalls++,
      onUncover: () => uncoveredCalls++,
      env,
    },
  );
  place.ready();
  place.show(true);
  assert.equal(placements.at(-1).shown, true);

  // Starting a mobile dock swipe adds `.lp-dock.dock-pull` -> view hides cleanly.
  dockPulling = true;
  mutationCb([{ type: "attributes", attributeName: "class", target: {} }]);
  stepFrame();
  assert.equal(coveredCalls, 1);
  assert.equal(placements.at(-1).shown, false);

  // Ending the swipe removes `.dock-pull` -> view uncovers cleanly.
  dockPulling = false;
  mutationCb([{ type: "attributes", attributeName: "class", target: {} }]);
  stepFrame();
  assert.equal(uncoveredCalls, 1);
  assert.equal(placements.at(-1).shown, true);

  place.stop();
});
