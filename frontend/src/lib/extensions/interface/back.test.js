// Mobile step-back (`marasi.ui.on_back`) over the real SDK, port, and bridge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { timed } from "../../testTime.js";
import { askInterfaceBack, BACK_TIMEOUT_MS, registerInterfaceBack } from "./back.js";
import { openInterface } from "./testKit.js";

const settled = () => new Promise((resolve) => setImmediate(resolve));

async function openWithBack({ shown = true } = {}) {
  const now = { shown };
  const kit = await openInterface({
    app: { back: { register: registerInterfaceBack } },
    isShown: () => now.shown,
  });
  await kit.marasi.ready();
  return { ...kit, now };
}

test("on_back intercepts Android Back while visible and stays when handler returns true", async (t) => {
  const kit = await openWithBack();
  t.after(kit.close);

  let left = 0;
  // Without a handler, askInterfaceBack returns false synchronously.
  assert.equal(askInterfaceBack(() => left++), false);
  assert.equal(left, 0);

  let steps = 0;
  const off = kit.marasi.ui.on_back(() => {
    steps++;
    return true;
  });
  await kit.marasi.log("in order");

  assert.equal(askInterfaceBack(() => left++), true);
  await settled();
  await kit.marasi.log("in order");
  assert.equal(steps, 1);
  assert.equal(left, 0);

  // Hidden interfaces never intercept Back.
  kit.now.shown = false;
  assert.equal(askInterfaceBack(() => left++), false);
  kit.now.shown = true;

  // Unsubscribing stops intercepting.
  off();
  await kit.marasi.log("in order");
  assert.equal(askInterfaceBack(() => left++), false);
});

test("on_back runs newest handler first and falls through to leave when false or thrown", async (t) => {
  const kit = await openWithBack();
  t.after(kit.close);

  const order = [];
  const off1 = kit.marasi.ui.on_back(async () => {
    order.push("outer");
    return false;
  });
  const off2 = kit.marasi.ui.on_back(async () => {
    order.push("inner");
    return true;
  });
  await kit.marasi.log("in order");

  let left = 0;
  assert.equal(askInterfaceBack(() => left++), true);
  await settled();
  await kit.marasi.log("in order");
  assert.deepEqual(order, ["inner"]);
  assert.equal(left, 0);

  // Remove inner; outer returns false -> calls leave().
  off2();
  assert.equal(askInterfaceBack(() => left++), true);
  await settled();
  await kit.marasi.log("in order");
  assert.deepEqual(order, ["inner", "outer"]);
  assert.equal(left, 1);

  // A throwing handler also falls through to leave().
  off1();
  kit.marasi.ui.on_back(() => {
    throw new Error("boom");
  });
  await kit.marasi.log("in order");
  assert.equal(askInterfaceBack(() => left++), true);
  await settled();
  await kit.marasi.log("in order");
  assert.equal(left, 2);
});

timed("a hung on_back handler times out and still leaves the page", async () => {
  const kit = await openWithBack();
  try {
    kit.marasi.ui.on_back(() => new Promise(() => {}));
    await kit.marasi.log("in order");

    let left = 0;
    assert.equal(askInterfaceBack(() => left++), true);
    assert.equal(left, 0);
    await new Promise((resolve) => setTimeout(resolve, BACK_TIMEOUT_MS + 50));
    assert.equal(left, 1);
  } finally {
    kit.close();
  }
});
