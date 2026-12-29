import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createInterfaceHostRegistry, followSlotRect, hostFor } from "./rehost.js";
import { hostInterface } from "./host.js";
import { createWire } from "./wire.js";

function fakeRect(left, top, right, bottom) {
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function makeElement(rect, { contentRect = null } = {}) {
  const listeners = new Map();
  return {
    rect,
    title: "Test rig",
    parentElement: { tagName: "DIV" },
    focused: false,
    getBoundingClientRect() {
      return this.rect;
    },
    closest(selector) {
      if (selector === "#content" && contentRect) {
        return { getBoundingClientRect: () => contentRect };
      }
      return null;
    },
    contains() {
      return false;
    },
    focus() {
      this.focused = true;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchFocus() {
      for (const fn of listeners.get("focus") ?? []) fn({ target: this });
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function makeEnv({ tooltips = [], innerWidth = 1200 } = {}) {
  let nowMs = 0;
  let nextFrame = 1;
  const frames = new Map();
  const winListeners = new Map();
  const resizeObservers = [];
  const mutationObservers = [];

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
    constructor(cb) {
      this.cb = cb;
      mutationObservers.push(this);
    }
    observe() {}
    disconnect() {}
    trigger() {
      this.cb();
    }
  }

  const backdrop = { className: "", style: {} };
  const classes = new Set();
  const doc = {
    activeElement: null,
    hidden: false,
    documentElement: {
      classList: {
        toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)),
        has: (name) => classes.has(name),
      },
    },
    body: { prepend() {} },
    createElement: () => backdrop,
    querySelector: () => null,
    querySelectorAll: (selector) => {
      if (selector.includes(".cm-tooltip")) return tooltips;
      return [];
    },
  };

  const win = {
    innerWidth,
    visualViewport: null,
    getComputedStyle: () => ({ backgroundColor: "rgb(255, 255, 255)" }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of winListeners.get(type) ?? []) fn(event);
    },
  };

  return {
    env: {
      doc,
      win,
      ResizeObserver: FakeResizeObserver,
      MutationObserver: FakeMutationObserver,
      requestAnimationFrame: (cb) => {
        const id = nextFrame++;
        frames.set(id, cb);
        return id;
      },
      cancelAnimationFrame: (id) => frames.delete(id),
      now: () => nowMs,
    },
    resizeObservers,
    mutationObservers,
    win,
    doc,
    backdrop,
    stepFrame(dt = 16) {
      nowMs += dt;
      const pending = [...frames.entries()];
      frames.clear();
      for (const [, cb] of pending) cb(nowMs);
    },
    pendingFrames: () => frames.size,
  };
}

// ---- Registry claim / release / handoff ----

test("interface host registry claims, hands off, and token-guards release", () => {
  const registry = createInterfaceHostRegistry();
  const slotA = { id: "slot-a" };
  const slotB = { id: "slot-b" };

  assert.equal(get(registry), null);
  assert.deepEqual(hostFor(get(registry), "rig-1", false), { active: false, slot: null });

  const releaseA = registry.claim("rig-1", slotA);
  assert.equal(get(registry).id, "rig-1");
  assert.equal(get(registry).element, slotA);
  assert.deepEqual(hostFor(get(registry), "rig-1", false), { active: true, slot: slotA });
  assert.deepEqual(hostFor(get(registry), "rig-2", false), { active: false, slot: null });

  // Visiting the rig's full rail page takes precedence over the preview slot.
  assert.deepEqual(hostFor(get(registry), "rig-1", true), { active: true, slot: null });

  // Claiming a new slot hands off cleanly; releasing the stale claim is a no-op.
  const releaseB = registry.claim("rig-1", slotB);
  assert.equal(get(registry).element, slotB);
  releaseA();
  assert.equal(get(registry).element, slotB);

  // Releasing the active claim hands back to hidden / rail.
  releaseB();
  assert.equal(get(registry), null);
  assert.deepEqual(hostFor(get(registry), "rig-1", false), { active: false, slot: null });

  // Reload requests notify subscribers without tearing down or altering slot state.
  const reloaded = [];
  const stopReload = registry.onReload((id) => reloaded.push(id));
  registry.requestReload("rig-1");
  registry.requestReload("");
  stopReload();
  registry.requestReload("rig-2");
  assert.deepEqual(reloaded, ["rig-1"]);
});

// ---- rAF slot rect tracking ----

test("followSlotRect tracks preview slot geometry via requestAnimationFrame and clips to #content", () => {
  const { env, resizeObservers, win, stepFrame } = makeEnv();
  const slot = makeElement(fakeRect(400, 50, 900, 650), { contentRect: fakeRect(76, 0, 1200, 700) });
  const rects = [];

  const stop = followSlotRect(slot, (rect) => rects.push(rect), env);
  assert.deepEqual(rects.at(-1), { x: 400, y: 50, width: 500, height: 600 });

  // Dragging a split divider resizes the slot and updates on the next animation frame.
  slot.rect = fakeRect(520, 50, 900, 650);
  resizeObservers[0].trigger();
  assert.equal(rects.length, 1); // Deferred until rAF.
  stepFrame(16);
  assert.deepEqual(rects.at(-1), { x: 520, y: 50, width: 380, height: 600 });

  // Pointer drag without resize still schedules rAF tracking.
  slot.rect = fakeRect(560, 50, 940, 650);
  win.dispatch("pointermove", { buttons: 1 });
  stepFrame(16);
  assert.deepEqual(rects.at(-1), { x: 560, y: 50, width: 380, height: 600 });

  stop();
  slot.rect = fakeRect(600, 50, 980, 650);
  win.dispatch("pointermove", { buttons: 1 });
  stepFrame(16);
  assert.equal(rects.length, 3);
});

// ---- hostInterface re-hosting without teardown or reload ----

test("hostInterface.rehost moves the single running view to a preview slot and back without recreating or reloading it", (t) => {
  const { env, stepFrame } = makeEnv();
  const railEl = makeElement(fakeRect(76, 0, 1076, 700));
  const slotEl = makeElement(fakeRect(500, 80, 1050, 620));

  let openCalls = 0;
  let bridgeOpens = 0;
  let focusCalls = 0;
  const placements = [];
  let relayWire = null;

  const views = {
    open({ id, hear }) {
      openCalls++;
      relayWire = createWire(id, { send: hear, receive() {} });
      return {
        say(text) {
          relayWire.hear(text);
        },
        place: (p) => placements.push(p),
        focus: () => focusCalls++,
        blur() {},
        close() {},
      };
    },
  };

  const hosted = hostInterface(railEl, {
    views,
    documentWith: () => "<html></html>",
    inner: { html: "<html></html>", id: "inner-1" },
    open: () => {
      bridgeOpens++;
      return { close() {} };
    },
    onStop() {},
    env,
  });
  t.after(() => {
    hosted.close();
    relayWire?.say({ link: { end: true } });
  });

  // Simulate relay coming up and reporting loaded.
  relayWire.say({ up: true });
  relayWire.say({ loaded: true });
  hosted.show(true);

  assert.equal(openCalls, 1);
  assert.equal(bridgeOpens, 1);
  assert.deepEqual(
    { x: placements.at(-1).x, y: placements.at(-1).y, width: placements.at(-1).width, height: placements.at(-1).height, shown: placements.at(-1).shown },
    { x: 76, y: 0, width: 1000, height: 700, shown: true },
  );

  // Re-host into Workshop preview slot: same view, same bridge, instant new coordinates, focus moved.
  hosted.rehost(slotEl);
  stepFrame(16);
  assert.equal(openCalls, 1);
  assert.equal(bridgeOpens, 1);
  assert.equal(railEl.listenerCount("focus"), 0);
  assert.equal(slotEl.listenerCount("focus"), 1);
  assert.deepEqual(
    { x: placements.at(-1).x, y: placements.at(-1).y, width: placements.at(-1).width, height: placements.at(-1).height, shown: placements.at(-1).shown },
    { x: 500, y: 80, width: 550, height: 540, shown: true },
  );

  slotEl.dispatchFocus();
  assert.equal(focusCalls, 1);

  // Hand back to full rail page: still the same view and bridge, back to rail coordinates.
  hosted.rehost(null);
  stepFrame(16);
  assert.equal(openCalls, 1);
  assert.equal(bridgeOpens, 1);
  assert.equal(railEl.listenerCount("focus"), 1);
  assert.equal(slotEl.listenerCount("focus"), 0);
  assert.deepEqual(
    { x: placements.at(-1).x, y: placements.at(-1).y, width: placements.at(-1).width, height: placements.at(-1).height, shown: placements.at(-1).shown },
    { x: 76, y: 0, width: 1000, height: 700, shown: true },
  );
});
