import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createColumnLayout } from "./createColumnLayout.js";
import {
  defaultLayout,
  defaultPhoneLayout,
} from "../lib/ledger/columnLayout.js";

/** An app config in memory, kept as JSON the way the bindings carry it. */
function fakeConfig() {
  const saved = {};
  return {
    saved,
    api: {
      get: async (formFactor) =>
        JSON.parse(saved[formFactor] ?? '{"order":[],"hidden":[],"shares":{}}'),
      set: async (formFactor, layout) => {
        if (layout.order.length) saved[formFactor] = JSON.stringify(layout);
        else delete saved[formFactor];
      },
    },
  };
}

test("a layout set on one launch reads back on the next", async () => {
  const config = fakeConfig();
  const first = createColumnLayout(config.api, "desktop", defaultLayout);
  const layout = { ...defaultLayout(), hidden: ["size"], shares: { host: 12 } };
  await first.set(layout);

  const next = createColumnLayout(config.api, "desktop", defaultLayout);
  await next.read();

  assert.deepEqual(get(next), layout);
});

test("the desktop and the phone keep their own layouts", async () => {
  const config = fakeConfig();
  await createColumnLayout(config.api, "desktop", defaultLayout).set({
    ...defaultLayout(),
    hidden: ["type"],
  });

  const phone = createColumnLayout(config.api, "phone", defaultPhoneLayout);
  await phone.read();

  assert.deepEqual(get(phone), defaultPhoneLayout());
});

test("nothing saved, or an unreadable config, starts from the default", async () => {
  const empty = createColumnLayout(
    fakeConfig().api,
    "phone",
    defaultPhoneLayout,
  );
  await empty.read();
  assert.deepEqual(get(empty), defaultPhoneLayout());

  const failing = createColumnLayout(
    {
      get: async () => {
        throw new Error("no config");
      },
    },
    "desktop",
    defaultLayout,
  );
  await failing.read();
  assert.deepEqual(get(failing), defaultLayout());
});

test("a change made before the saved layout loads is kept", async () => {
  const config = fakeConfig();
  config.saved.desktop = JSON.stringify({
    ...defaultLayout(),
    hidden: ["time"],
  });
  const store = createColumnLayout(config.api, "desktop", defaultLayout);
  const mine = { ...defaultLayout(), hidden: ["size"] };

  const reading = store.read();
  await store.set(mine);
  await reading;

  assert.deepEqual(get(store), mine);
});

test("Reset columns goes back to the default and forgets the saved layout", async () => {
  const config = fakeConfig();
  const store = createColumnLayout(config.api, "desktop", defaultLayout);
  await store.set({ ...defaultLayout(), hidden: ["size"] });

  await store.reset();

  assert.deepEqual(get(store), defaultLayout());
  assert.equal(config.saved.desktop, undefined);
});

test("the last layout set is the one saved, however slow an earlier save is", async () => {
  const config = fakeConfig();
  let release;
  const held = new Promise((resolve) => (release = resolve));
  const calls = [];
  const api = {
    ...config.api,
    set: async (formFactor, layout) => {
      calls.push(layout);
      // The first save (a drag's end) is slow to reach Go.
      if (calls.length === 1) await held;
      await config.api.set(formFactor, layout);
    },
  };
  const store = createColumnLayout(api, "desktop", defaultLayout);
  const dragged = { ...defaultLayout(), hidden: ["size"] };
  const undone = defaultLayout();
  const reset = { ...defaultLayout(), hidden: ["time"] };

  const saves = [store.set(dragged), store.set(reset), store.set(undone)];
  release();
  await Promise.all(saves);

  assert.deepEqual(JSON.parse(config.saved.desktop), undone);
  assert.deepEqual(calls.at(-1), undone);
  assert.ok(!calls.includes(reset), "a layout replaced before it was sent isn't sent");
});

test("a saved layout reads against the form factor's own columns", async () => {
  const config = fakeConfig();
  const columns = {
    path: { name: "Path", share: 10, min: 6, required: true },
    host: { name: "Host", share: 7, min: 4 },
  };
  const initial = () => ({ order: ["path", "host"], hidden: [], shares: {} });
  config.saved.phone = JSON.stringify({
    order: ["host", "path", "time"],
    hidden: ["host", "time"],
    shares: { host: 5 },
  });
  const phone = createColumnLayout(config.api, "phone", initial, columns);

  await phone.read();

  assert.deepEqual(get(phone), {
    order: ["host", "path"],
    hidden: ["host"],
    shares: { host: 5 },
  });
  assert.equal(phone.columns, columns);
});
