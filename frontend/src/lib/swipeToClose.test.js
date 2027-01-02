// The mobile app's swipe down to close a sheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CLOSE_PX, closesAt, HEADER_PX, headerPx, installSwipeToClose, SHEETS, slideOutMs } from "./swipeToClose.js";

// A root that keeps its listeners, and sends events to them.
function fakeRoot() {
  const listeners = new Map();
  return {
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    send: (type, event) => listeners.get(type)?.(event),
    listening: () => listeners.size,
  };
}

// Frames and timers that run when the test says.
function fakeTime() {
  const queue = [];
  return {
    frame: (fn) => queue.push(fn),
    cancelFrame: () => {},
    later: (fn) => queue.push(fn),
    run() {
      while (queue.length) queue.shift()();
    },
  };
}

// A sheet, and a target inside it: `scrolled` scrolls the target, `field`
// makes it a text field.
function fakeSheet({ dialog = false, scrolled = 0, field = false, header } = {}) {
  const sheet = {
    dataset: header == null ? {} : { sheetHeader: String(header) },
    tagName: dialog ? "DIALOG" : "DIV",
    open: true,
    isConnected: true,
    style: {},
    parentElement: null,
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: 0 }),
  };
  const target = {
    parentElement: sheet,
    scrollTop: scrolled,
    scrollHeight: 1000,
    clientHeight: 400,
    closest: (selector) => (selector === SHEETS ? sheet : field ? target : null),
  };
  return { sheet, target };
}

function touch(target, y, t, x = 100) {
  return { target, touches: [{ clientX: x, clientY: y }], timeStamp: t, preventDefault() { this.prevented = true; } };
}

// A drag from `from` down to `to` over `steps` moves, `ms` apart.
function drag(root, target, from, to, { steps = 6, ms = 16, x = 100 } = {}) {
  root.send("touchstart", touch(target, from, 0, x));
  let last;
  for (let i = 1; i <= steps; i++) {
    last = touch(target, from + ((to - from) * i) / steps, i * ms, x);
    root.send("touchmove", last);
  }
  root.send("touchend", {});
  return last;
}

function setup(sheetOptions, { closes = true } = {}) {
  const root = fakeRoot();
  const time = fakeTime();
  const { sheet, target } = fakeSheet(sheetOptions);
  let open = ["modal"];
  const calls = [];
  const stop = installSwipeToClose(root, {
    close: () => {
      calls.push("close");
      if (closes) {
        open = [];
        if (sheet.tagName === "DIALOG") sheet.open = false;
      }
    },
    snapshot: () => open,
    height: () => 800,
    time,
  });
  return { root, time, sheet, target, calls, stop };
}

test("a long or fast drag closes; a short slow one does not", () => {
  assert.equal(closesAt(CLOSE_PX + 1, 0), true);
  assert.equal(closesAt(60, 0.8), true);
  assert.equal(closesAt(60, 0.2), false);
  assert.equal(closesAt(30, 2), false);
});

test("the slide out follows the finger's speed, within 140 to 260 ms", () => {
  assert.equal(slideOutMs(600, 10), 140);
  assert.equal(slideOutMs(600, 0.1), 260);
});

test("a long drag down slides the sheet out, then closes it", () => {
  const { root, time, sheet, target, calls } = setup();
  const last = drag(root, target, 300, 600);
  assert.equal(last.prevented, true);
  time.run();
  assert.deepEqual(calls, ["close"]);
  assert.equal(sheet.style.transform, "translate3d(0, 100%, 0)");
});

test("a short drag springs back without closing", () => {
  const { root, time, sheet, target, calls } = setup();
  drag(root, target, 300, 330, { ms: 60 });
  time.run();
  assert.deepEqual(calls, []);
  assert.equal(sheet.style.transform, "");
});

test("a sheet that stays open (it asks about edits) springs back", () => {
  const { root, time, sheet, target, calls } = setup({}, { closes: false });
  drag(root, target, 300, 600);
  time.run();
  assert.deepEqual(calls, ["close"]);
  assert.equal(sheet.style.transform, "");
});

test("a closed dialog is put back in place for next time", () => {
  const { root, time, sheet, target } = setup({ dialog: true });
  drag(root, target, 300, 600);
  time.run();
  assert.equal(sheet.open, false);
  assert.equal(sheet.style.transform, "");
});

test("up and sideways drags are left to the page", () => {
  const up = setup();
  const last = drag(up.root, up.target, 600, 300);
  up.time.run();
  assert.notEqual(last.prevented, true);
  assert.deepEqual(up.calls, []);

  const side = setup();
  side.root.send("touchstart", touch(side.target, 300, 0, 100));
  const move = touch(side.target, 310, 16, 200);
  side.root.send("touchmove", move);
  side.root.send("touchend", {});
  assert.notEqual(move.prevented, true);
});

test("scrolled content scrolls back first; the header swipes anyway", () => {
  const body = setup({ scrolled: 120 });
  drag(body.root, body.target, 300, 600);
  body.time.run();
  assert.deepEqual(body.calls, []);

  const header = setup({ scrolled: 120 });
  drag(header.root, header.target, HEADER_PX - 20, 600);
  header.time.run();
  assert.deepEqual(header.calls, ["close"]);
});

test("a drag in a text field selects text; from the header it closes", () => {
  const body = setup({ field: true });
  drag(body.root, body.target, 300, 600);
  body.time.run();
  assert.deepEqual(body.calls, []);

  const header = setup({ field: true });
  drag(header.root, header.target, 10, 600);
  header.time.run();
  assert.deepEqual(header.calls, ["close"]);
});

// The Logbook's evidence sheet: found by its own class (as the page marks
// it, among the selectors SHEETS lists), with its backdrop just before it.
// Closing takes the class away; the box stays in the page.
function evidenceSheet({ closes = true } = {}) {
  const root = fakeRoot();
  const time = fakeTime();
  const backdrop = { style: {}, matches: (s) => s === "[data-sheet-backdrop]" };
  const sheet = {
    tagName: "DIV",
    isConnected: true,
    style: {},
    parentElement: null,
    previousElementSibling: backdrop,
    classes: ["logbook-evidence-sheet"],
    matches: (s) => s.split(",").some((one) => sheet.classes.includes(one.trim().slice(1))),
    getBoundingClientRect: () => ({ top: 0 }),
  };
  const target = {
    parentElement: sheet,
    scrollTop: 0,
    closest: (s) => (s.split(",").some((one) => one.trim() === ".logbook-evidence-sheet") ? sheet : null),
  };
  const calls = [];
  installSwipeToClose(root, {
    close: () => {
      calls.push("close");
      if (closes) sheet.classes = [];
    },
    snapshot: () => [],
    height: () => 800,
    time,
  });
  return { root, time, sheet, backdrop, target, calls };
}

test("the Logbook's evidence sheet is a sheet: a long drag closes it and leaves it in place for next time", () => {
  const { root, time, sheet, backdrop, target, calls } = evidenceSheet();
  drag(root, target, 300, 600);
  time.run();
  assert.deepEqual(calls, ["close"]);
  assert.equal(sheet.style.transform, "");
  assert.equal(backdrop.style.opacity, "");
});

test("the backdrop fades as the sheet is dragged, and comes back on a short drag", () => {
  const { root, time, backdrop, target, calls } = evidenceSheet();
  root.send("touchstart", touch(target, 300, 0));
  root.send("touchmove", touch(target, 700, 16));
  time.run();
  assert.equal(backdrop.style.opacity, "0.5");
  root.send("touchmove", touch(target, 330, 400));
  root.send("touchend", {});
  time.run();
  assert.deepEqual(calls, []);
  assert.equal(backdrop.style.opacity, "");
});

test("stopping removes every listener", () => {
  const { root, target, stop } = setup();
  // Idle: only passive touchstart is registered so compositor scroll is unblocked.
  assert.equal(root.listening(), 1);
  // Active sheet drag attaches touchmove/touchend/touchcancel transiently.
  root.send("touchstart", touch(target, 10, 0));
  assert.equal(root.listening(), 4);
  stop();
  assert.equal(root.listening(), 0);
});

test("a sheet can set its own header height", () => {
  assert.equal(headerPx({ dataset: {} }), HEADER_PX);
  assert.equal(headerPx({ dataset: { sheetHeader: "0" } }), 0);
  assert.equal(headerPx({ dataset: { sheetHeader: "oops" } }), HEADER_PX);
  assert.equal(headerPx(null), HEADER_PX);
});

test("with no header, a drag in an editor at the sheet's top is left to the editor", () => {
  const editor = setup({ field: true, header: 0 });
  drag(editor.root, editor.target, 10, 600);
  editor.time.run();
  assert.deepEqual(editor.calls, []);
  const plain = setup({ header: 0 });
  drag(plain.root, plain.target, 10, 600);
  plain.time.run();
  assert.deepEqual(plain.calls, ["close"]);
});

test("the Ledger drawer, Project action sheet and Armory sheets are sheets", () => {
  const selectors = SHEETS.split(", ");
  assert.ok(selectors.includes(".ledger-drawer-sheet"));
  assert.ok(selectors.includes(".project-sheet"));
  assert.ok(selectors.includes(".armory-sheet"));
});

test("a step sheet (the maximised Ledger drawer) springs back in place as it steps back", () => {
  const { root, time, sheet, target, calls } = setup();
  sheet.dataset.sheetStep = "";
  drag(root, target, 300, 600);
  assert.deepEqual(calls, ["close"]);
  assert.equal(sheet.style.transform, "");
  time.run();
  assert.deepEqual(calls, ["close"]);
  assert.equal(sheet.style.transition, "");
});

test("a short drag on a step sheet does not step back", () => {
  const { root, time, sheet, target, calls } = setup();
  sheet.dataset.sheetStep = "";
  drag(root, target, 300, 330, { ms: 60 });
  time.run();
  assert.deepEqual(calls, []);
});
