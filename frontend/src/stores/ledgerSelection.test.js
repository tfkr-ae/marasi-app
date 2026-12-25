// The Ledger's multi-row selection: click, ⌘-click, ⇧-click, ⌘⇧-click,
// drag sweeps, ⇧↑/↓, select all and right-click, and the actions the context
// menu runs on the selected pairs one at a time. Bulk actions on a
// selection are in ledgerBulk.test.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createLedgerStore, focusedPair, rowMenuTarget, selectedPairs } from "./createLedgerStore.js";
import { fakeApi, pair } from "./ledgerTestFixtures.js";

// The live view a…e; the table reads it newest first: e, d, c, b, a.
async function storeWith(liveView = ["a", "b", "c", "d", "e"].map((id) => pair(id)), options = {}) {
  const api = { ...fakeApi({ liveView, ...options }), ...options.extra };
  const store = createLedgerStore(api);
  await store.populate();
  return { store, api };
}

const selected = (store) => [...get(store).selection.ids].sort();
const plain = {};
const toggle = { toggle: true };
const range = { range: true };

test("a click selects only that row and focuses it", async () => {
  const { store } = await storeWith();
  store.clickRow("d", plain);
  store.clickRow("b", plain);
  assert.deepEqual(selected(store), ["b"]);
  assert.equal(get(store).selection.focus, "b");
  assert.equal(focusedPair(get(store)).ID, "b");
});

test("⌘-click toggles a row and moves the anchor there", async () => {
  const { store } = await storeWith();
  store.clickRow("d", plain);
  store.clickRow("b", toggle);
  assert.deepEqual(selected(store), ["b", "d"]);
  assert.equal(get(store).selection.focus, "b");
  assert.equal(get(store).selection.anchor, "b");

  store.clickRow("b", toggle);
  assert.deepEqual(selected(store), ["d"]);
  assert.equal(get(store).selection.focus, "d", "the focus stays on a selected row");

  store.clickRow("d", toggle);
  assert.deepEqual(selected(store), []);
  assert.equal(get(store).selection.focus, null, "the drawer closes with nothing selected");
});

test("⇧-click selects the range from the anchor, replacing the selection", async () => {
  const { store } = await storeWith();
  // The table reads e, d, c, b, a.
  store.clickRow("a", plain);
  store.clickRow("e", toggle);
  store.clickRow("c", range);
  assert.deepEqual(selected(store), ["c", "d", "e"], "from the anchor e down to c");
  assert.equal(get(store).selection.focus, "c");

  store.clickRow("a", range);
  assert.deepEqual(selected(store), ["a", "b", "c", "d", "e"], "the anchor stays at e");
  store.clickRow("d", range);
  assert.deepEqual(selected(store), ["d", "e"]);
});

test("⌘⇧-click adds the range from the anchor to the selection", async () => {
  const { store } = await storeWith();
  store.clickRow("a", plain);
  store.clickRow("d", toggle);
  store.clickRow("e", { toggle: true, range: true });
  assert.deepEqual(selected(store), ["a", "d", "e"]);
});

test("⇧-click with no anchor selects just that row", async () => {
  const { store } = await storeWith();
  store.clickRow("c", range);
  assert.deepEqual(selected(store), ["c"]);
});

test("selected pairs come in table order", async () => {
  const { store } = await storeWith();
  store.clickRow("a", plain);
  store.clickRow("d", toggle);
  store.clickRow("b", toggle);
  assert.deepEqual(selectedPairs(get(store)).map((p) => p.ID), ["d", "b", "a"]);
});

test("dragging across rows sweeps the range from the pressed row", async () => {
  const { store } = await storeWith();
  store.startSweep("d");
  assert.deepEqual(selected(store), ["d"], "pressing selects the row");
  store.sweepTo("b");
  assert.deepEqual(selected(store), ["b", "c", "d"]);
  store.sweepTo("c");
  assert.deepEqual(selected(store), ["c", "d"], "sweeping back shrinks the range");
  assert.equal(get(store).selection.focus, "c");
  store.endSweep();
  store.sweepTo("a");
  assert.deepEqual(selected(store), ["c", "d"], "moving after the release changes nothing");

  store.clickRow("a", range);
  assert.deepEqual(selected(store), ["a", "b", "c", "d"], "the pressed row is the anchor");
});

test("⇧↑/↓ extend the selection from the anchor; plain ↑/↓ select one row", async () => {
  const { store } = await storeWith();
  store.clickRow("c", plain);
  store.stepSelection(1, { extend: true });
  store.stepSelection(1, { extend: true });
  assert.deepEqual(selected(store), ["a", "b", "c"]);
  assert.equal(get(store).selection.focus, "a");
  store.stepSelection(-1, { extend: true });
  assert.deepEqual(selected(store), ["b", "c"], "moving back toward the anchor shrinks it");
  store.stepSelection(-1);
  assert.deepEqual(selected(store), ["c"]);
});

test("right-clicking a selected row targets the selection; another row targets itself; neither moves the drawer", async () => {
  const { store } = await storeWith();
  store.clickRow("a", plain);
  store.clickRow("c", range);
  const inside = rowMenuTarget(get(store), "b");
  assert.deepEqual(inside.pairs.map((pair) => pair.ID).sort(), ["a", "b", "c"]);
  const outside = rowMenuTarget(get(store), "e");
  assert.deepEqual(outside.pairs.map((pair) => pair.ID), ["e"]);
  assert.deepEqual(outside.selection, { ids: ["e"] });
  assert.deepEqual(selected(store), ["a", "b", "c"], "the selection is unchanged");
  assert.equal(focusedPair(get(store))?.ID, "c", "the drawer keeps its pair");
});

test("focusing a selected pair shows it in the drawer and keeps the selection", async () => {
  const { store } = await storeWith();
  store.clickRow("a", plain);
  store.clickRow("c", range);
  store.focusPair("b");
  assert.deepEqual(selected(store), ["a", "b", "c"]);
  assert.equal(focusedPair(get(store)).ID, "b");
  store.focusPair("e");
  assert.deepEqual(selected(store), ["e"], "an unselected pair is selected alone");
});

test("selectIDs selects the listed rows that the table shows", async () => {
  const { store } = await storeWith();
  store.selectIDs(["b", "zzz", "d"]);
  assert.deepEqual(selected(store), ["b", "d"]);
  assert.equal(get(store).selection.focus, "d", "the focus is the topmost");
});

test("sending to Armory makes one template per pair", async () => {
  const calls = [];
  const { store } = await storeWith(undefined, {
    extra: {
      sendToArmory: async (id) => {
        calls.push(["sendToArmory", id]);
        return "sendToArmory-result";
      },
    },
  });
  const result = await store.sendToArmory(["a", "b"]);
  assert.deepEqual(result, {
    done: 2,
    failed: 0,
    results: ["sendToArmory-result", "sendToArmory-result"],
  });
  assert.deepEqual(calls, [
    ["sendToArmory", "a"],
    ["sendToArmory", "b"],
  ]);
});

test("pairs that leave the table leave the selection; the focus moves to one that stays", async () => {
  const { store } = await storeWith(
    [pair("a"), pair("b", { ContentType: "text/css" }), pair("c")],
  );
  store.clickRow("a", plain);
  store.clickRow("b", toggle);
  assert.equal(get(store).selection.focus, "b");
  await store.saveExclusion(["text/css"]);
  assert.deepEqual(selected(store), ["a"]);
  assert.equal(get(store).selection.focus, "a");
});
