import { test } from "node:test";
import assert from "node:assert/strict";
import { timed } from "../../testTime.js";
import { hostInterface } from "./host.js";
import { CRASH_LOOP_WINDOW_MS, createTerminationRecovery } from "./recovery.js";
import { createWire } from "./wire.js";

function makeRect(left, top, right, bottom) {
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

function makeHostEnv() {
  let nowMs = 0;
  let nextFrame = 1;
  const frames = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const classes = new Set();

  class FakeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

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
    createElement: () => ({ className: "", style: {} }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(docListeners.get(type) ?? [])]) fn(event);
    },
    listenerCount: (type) => docListeners.get(type)?.size ?? 0,
  };

  const win = {
    innerWidth: 1000,
    visualViewport: null,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(winListeners.get(type) ?? [])]) fn(event);
    },
    listenerCount: (type) => winListeners.get(type)?.size ?? 0,
  };

  const element = {
    rect: makeRect(76, 0, 1000, 700),
    title: "Test rig",
    parentElement: { tagName: "DIV" },
    getBoundingClientRect() {
      return this.rect;
    },
    closest: () => null,
    contains: () => false,
    focus() {},
    addEventListener() {},
    removeEventListener() {},
  };

  return {
    element,
    doc,
    win,
    classes,
    env: {
      doc,
      win,
      ResizeObserver: FakeObserver,
      MutationObserver: FakeObserver,
      requestAnimationFrame: (cb) => {
        const id = nextFrame++;
        frames.set(id, cb);
        return id;
      },
      cancelAnimationFrame: (id) => frames.delete(id),
      now: () => nowMs,
    },
    stepFrame(dt = 16) {
      nowMs += dt;
      const pending = [...frames.entries()];
      frames.clear();
      for (const [, cb] of pending) cb(nowMs);
    },
  };
}

function makeFakeViews() {
  const placements = [];
  const receivedByRelay = [];
  let relayWire = null;
  let triggerTerminated = null;
  let closeCalls = 0;

  const views = {
    open({ id, hear, terminated }) {
      triggerTerminated = terminated;
      relayWire = createWire(id, {
        send: hear,
        receive(message) {
          receivedByRelay.push(message);
        },
      });
      return {
        say: (text) => relayWire.hear(text),
        place: (p) => placements.push(p),
        focus() {},
        blur() {},
        close() {
          closeCalls++;
        },
      };
    },
  };

  return {
    views,
    placements,
    receivedByRelay,
    get closeCalls() {
      return closeCalls;
    },
    bringUp() {
      relayWire.say({ up: true });
      relayWire.say({ loaded: true });
    },
    pong(n = 1) {
      relayWire.say({ link: { pong: n } });
    },
    terminate() {
      triggerTerminated();
    },
  };
}

// ---- createTerminationRecovery state machine ----

test("active termination auto-reloads once and trips the crash-loop guard on a rapid repeat", () => {
  let clock = 1_000;
  const recovery = createTerminationRecovery({ now: () => clock });

  assert.equal(recovery.onTerminated({ visible: true }), "reload");
  assert.equal(recovery.isPending(), false);

  // A second crash inside the crash-loop window stops auto-reloading.
  clock += 2_000;
  assert.equal(recovery.onTerminated({ visible: true }), "stop");
  assert.equal(recovery.isPending(), false);

  // Manual Reload resets the guard so a future isolated crash recovers again.
  recovery.reset();
  clock += 500;
  assert.equal(recovery.onTerminated({ visible: true }), "reload");
});

test("a later termination outside the crash-loop window auto-reloads again", () => {
  let clock = 1_000;
  const recovery = createTerminationRecovery({ now: () => clock });

  assert.equal(recovery.onTerminated({ visible: true }), "reload");
  clock += CRASH_LOOP_WINDOW_MS + 1;
  assert.equal(recovery.onTerminated({ visible: true }), "reload");
});

test("hidden or backgrounded termination defers reload until next visit and still guards against crash loops", () => {
  let clock = 1_000;
  const recovery = createTerminationRecovery({ now: () => clock });

  // Terminated while hidden/backgrounded: defer rather than reloading immediately.
  assert.equal(recovery.onTerminated({ visible: false }), "defer");
  assert.equal(recovery.isPending(), true);

  // Later return to the page / foreground triggers a single reload.
  clock += 60_000;
  assert.equal(recovery.onVisible(), true);
  assert.equal(recovery.isPending(), false);
  assert.equal(recovery.onVisible(), false);

  // If that deferred reload crashes right away, the crash-loop window is measured
  // from when the reload started, so it stops instead of looping.
  clock += 1_500;
  assert.equal(recovery.onTerminated({ visible: true }), "stop");
});

// ---- hostInterface termination and foreground resume ----

test("hostInterface tears down immediately on native renderer termination and notifies onTerminated", () => {
  const { element, doc, win, classes, env } = makeHostEnv();
  const fake = makeFakeViews();
  let bridgeClosed = 0;
  let endDelivered = false;
  let terminatedCalls = 0;
  let stopCalls = 0;

  const hosted = hostInterface(element, {
    views: fake.views,
    documentWith: () => "<html></html>",
    inner: { html: "<html></html>", id: "inner-1" },
    open(port) {
      port.onmessage = ({ data }) => {
        if (data?.end) endDelivered = true;
      };
      return {
        close() {
          bridgeClosed++;
        },
      };
    },
    onStop() {
      stopCalls++;
    },
    onTerminated() {
      terminatedCalls++;
    },
    env,
  });

  fake.bringUp();
  hosted.show(true);
  assert.equal(fake.placements.at(-1).shown, true);

  // Native renderer dies: dead view is closed synchronously (no LEAVING_MS delay),
  // bridge drains immediately, listeners detach, and onTerminated fires once.
  fake.terminate();
  fake.terminate();

  assert.equal(fake.closeCalls, 1);
  assert.equal(bridgeClosed, 1);
  assert.equal(endDelivered, true);
  assert.equal(terminatedCalls, 1);
  assert.equal(stopCalls, 0);
  assert.equal(fake.placements.at(-1).shown, false);
  assert.equal(classes.has("see-through"), false);
  assert.equal(doc.listenerCount("visibilitychange"), 0);
  assert.equal(win.listenerCount("pageshow"), 0);
});

test("hostInterface refreshes placement and sends an immediate ping on foreground resume", (t) => {
  const { element, doc, win, env } = makeHostEnv();
  const fake = makeFakeViews();

  const hosted = hostInterface(element, {
    views: fake.views,
    documentWith: () => "<html></html>",
    inner: { html: "<html></html>", id: "inner-1" },
    open: () => ({ close() {} }),
    onStop() {},
    env,
  });
  t.after(() => hosted.close());

  fake.bringUp();
  hosted.show(true);
  const placementsBefore = fake.placements.length;
  const pingsBefore = fake.receivedByRelay.filter((m) => m.link?.ping).length;

  // Simulate app backgrounding then returning to foreground with identical geometry.
  doc.hidden = true;
  doc.dispatch("visibilitychange");
  assert.equal(fake.placements.length, placementsBefore);

  doc.hidden = false;
  doc.dispatch("visibilitychange");

  assert.equal(fake.placements.length, placementsBefore + 1);
  assert.equal(fake.placements.at(-1).shown, true);
  assert.equal(fake.receivedByRelay.filter((m) => m.link?.ping).length, pingsBefore + 1);

  // pageshow also refreshes placement and probes liveness.
  win.dispatch("pageshow");
  assert.equal(fake.placements.length, placementsBefore + 2);
  assert.equal(fake.receivedByRelay.filter((m) => m.link?.ping).length, pingsBefore + 2);
});

timed("hostInterface marks an unresponsive view stuck after foreground resume if pings go unanswered", async () => {
  const { element, doc, env } = makeHostEnv();
  const fake = makeFakeViews();
  const stuckStates = [];

  const hosted = hostInterface(element, {
    views: fake.views,
    documentWith: () => "<html></html>",
    inner: { html: "<html></html>", id: "inner-1" },
    open: () => ({ close() {} }),
    onStop() {},
    onStuck: (now) => stuckStates.push(now),
    env,
  });

  fake.bringUp();
  hosted.show(true);

  // Background, then return to foreground without answering any pings.
  doc.hidden = true;
  doc.dispatch("visibilitychange");
  doc.hidden = false;
  doc.dispatch("visibilitychange");

  // Wait for missed pings to cross MISSED.shown.
  await new Promise((resolve) => setTimeout(resolve, 9_000));
  assert.deepEqual(stuckStates, [true]);
  assert.equal(fake.placements.at(-1).shown, false);

  // Answering a pong recovers the view.
  fake.pong();
  assert.deepEqual(stuckStates, [true, false]);
  assert.equal(fake.placements.at(-1).shown, true);

  hosted.close();
});
