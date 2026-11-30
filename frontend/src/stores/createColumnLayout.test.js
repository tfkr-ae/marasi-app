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
