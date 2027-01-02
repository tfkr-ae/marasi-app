import { test } from "node:test";
import assert from "node:assert/strict";
import { swipePanes } from "../paneSwipe.js";
import { DISTANCE } from "../ledger/drawerSwipe.js";
import {
  ARMORY_PHONE_TABS,
  armoryPagerTakes,
  hasRunValidationError,
  nextPhoneTab,
  phoneTabIndex,
} from "./phonePager.js";

function fakePagerNode() {
  const listeners = new Map();
  const styles = new Map();
  return {
    dataset: {},
    style: {
      setProperty: (k, v) => styles.set(k, v),
      removeProperty: (k) => styles.delete(k),
      get: (k) => styles.get(k),
    },
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    send: (type, event) => listeners.get(type)?.(event),
  };
}

function fakeElement(matchesHorizontalScroll) {
  return {
    closest: (selector) => (matchesHorizontalScroll && selector === "[data-horizontal-scroll]" ? {} : null),
  };
}

function swipeHorizontally(node, target, startX, endX) {
  let prevented = false;
  node.send("touchstart", { touches: [{ clientX: startX, clientY: 120 }], target });
  const midX = startX + (endX - startX) / 2;
  node.send("touchmove", {
    touches: [{ clientX: midX, clientY: 120 }],
    cancelable: true,
    preventDefault: () => {
      prevented = true;
    },
  });
  node.send("touchmove", {
    touches: [{ clientX: endX, clientY: 120 }],
    cancelable: true,
    preventDefault: () => {
      prevented = true;
    },
  });
  node.send("touchend", { touches: [] });
  return { prevented };
}

test("armoryPagerTakes leaves [data-horizontal-scroll] ribbons alone (including text-node targets)", () => {
  const ribbonButton = fakeElement(true);
  const ribbonTextNode = { parentElement: ribbonButton };
  const editorNode = fakeElement(false);
  const editorTextNode = { parentElement: editorNode };

  assert.equal(armoryPagerTakes(-80, ribbonButton), false);
  assert.equal(armoryPagerTakes(80, ribbonTextNode), false);
  assert.equal(armoryPagerTakes(-80, editorNode), true);
  assert.equal(armoryPagerTakes(80, editorTextNode), true);
  assert.equal(armoryPagerTakes(-80, null), true);
});

test("Armory phone pager switches Request -> Params -> Run, skips Mark ribbon, and hands right swipe on Request to dock", () => {
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancelRaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};

  try {
    const node = fakePagerNode();
    let index = 0;
    const dockEvents = [];
    const pullLeft = {
      move: (g) => {
        dockEvents.push(["move", g.dx]);
        return true;
      },
      end: () => dockEvents.push(["end"]),
      cancel: () => dockEvents.push(["cancel"]),
    };
    const updateAction = () =>
      action.update({
        index,
        count: ARMORY_PHONE_TABS.length,
        enabled: () => true,
        takes: armoryPagerTakes,
        pullLeft,
        onChange: (next) => {
          index = next;
        },
      });

    const action = swipePanes(node, {
      index,
      count: ARMORY_PHONE_TABS.length,
      enabled: () => true,
      takes: armoryPagerTakes,
      pullLeft,
      onChange: (next) => {
        index = next;
      },
    });

    // Horizontal swipe starting on the Mark ribbon must NOT page tabs or call dock.
    const onRibbon = swipeHorizontally(node, fakeElement(true), 240, 240 - DISTANCE - 40);
    assert.equal(onRibbon.prevented, false);
    assert.equal(index, 0);
    assert.deepEqual(dockEvents, []);

    // Right swipe on Request (index 0) hands off to template dock instead of staying on pager.
    const toDock = swipeHorizontally(node, fakeElement(false), 40, 40 + DISTANCE + 40);
    assert.equal(toDock.prevented, true);
    assert.equal(index, 0);
    assert.equal(dockEvents.at(-1)[0], "end");

    // Left swipe on Request pages to Params (index 1).
    swipeHorizontally(node, fakeElement(false), 260, 260 - DISTANCE - 40);
    assert.equal(index, 1);
    updateAction();

    // Left swipe on Params pages to Run (index 2).
    swipeHorizontally(node, fakeElement(false), 260, 260 - DISTANCE - 40);
    assert.equal(index, 2);
    updateAction();

    // Right swipe on Run pages back to Params (index 1) without invoking dock.
    const prevDockLen = dockEvents.length;
    swipeHorizontally(node, fakeElement(false), 40, 40 + DISTANCE + 40);
    assert.equal(index, 1);
    assert.equal(dockEvents.length, prevDockLen);

    action.destroy();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancelRaf;
  }
});

test("phoneTabIndex and nextPhoneTab handle 3-tab wraparound and Home/End", () => {
  assert.equal(phoneTabIndex("request"), 0);
  assert.equal(phoneTabIndex("parameters"), 1);
  assert.equal(phoneTabIndex("run"), 2);
  assert.equal(phoneTabIndex("unknown"), 0);

  assert.equal(nextPhoneTab("request", "ArrowRight"), "parameters");
  assert.equal(nextPhoneTab("run", "ArrowRight"), "request");
  assert.equal(nextPhoneTab("request", "ArrowLeft"), "run");
  assert.equal(nextPhoneTab("parameters", "Home"), "request");
  assert.equal(nextPhoneTab("request", "End"), "run");
  assert.equal(nextPhoneTab("request", "Enter"), null);
});

test("hasRunValidationError lights the Run dot for server errors or missing per-position wordlists", () => {
  assert.equal(hasRunValidationError({ validationError: "missing Host header" }), true);
  assert.equal(
    hasRunValidationError({
      validationError: "",
      wireResolution: { perPosition: true, missingCount: 1 },
      positionCount: 2,
    }),
    true,
  );
  assert.equal(
    hasRunValidationError({
      validationError: "",
      wireResolution: { perPosition: true, missingCount: 0 },
      positionCount: 2,
    }),
    false,
  );
  assert.equal(
    hasRunValidationError({
      validationError: "",
      wireResolution: { perPosition: true, missingCount: 1 },
      positionCount: 0,
    }),
    false,
  );
});
