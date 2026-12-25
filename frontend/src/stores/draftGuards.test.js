import { test } from "node:test";
import { writable } from "svelte/store";
import assert from "node:assert/strict";
import { select } from "../lib/storeSelect.js";
import { createLaunchpadStore, unsavedDraftCount } from "./createLaunchpadStore.js";

function fakeApi() {
  return {
    getLaunchpads: async () => [
      { ID: "a", Name: "A" },
      { ID: "b", Name: "B" },
    ],
    getEntries: async (id) => [{ ID: `${id}-1` }],
    getRawDetails: async (id) => ({ Request: { ID: id, Raw: `GET /${id}` } }),
    pendingLaunches: async () => [],
    launchConnections: async () => [],
  };
}

test("the unsaved draft count is reported each time it changes, and only then", async () => {
  const store = createLaunchpadStore(fakeApi());
  const reported = [];
  const stop = select(store, unsavedDraftCount).subscribe((count) => reported.push(count));

  await store.populate();
  store.updateDraft("a", "GET /edited");
  store.updateDraft("a", "GET /edited-again");
  await store.selectLaunchpad("b");
  store.updateDraft("b", "GET /b-edited");
  store.revertDraft("a");
  store.clear();
  stop();
  store.updateDraft("b", "GET /after-stop");

  assert.deepEqual(reported, [0, 1, 2, 1, 0]);
});

test("a draft kept from a launchpad another client deleted still counts until discarded", async () => {
  const store = createLaunchpadStore(fakeApi());
  const reported = [];
  const stop = select(store, unsavedDraftCount).subscribe((count) => reported.push(count));

  await store.populate();
  store.updateDraft("a", "GET /edited");
  await store.onLaunchpadDeleted({ ID: "a" });
  assert.deepEqual(reported, [0, 1], "the kept draft still counts, and never twice");
  store.discardOrphanedDraft("a");
  stop();

  assert.deepEqual(reported, [0, 1, 0]);
});

test("the app's own delete discards its dirty draft even when launchpad.deleted arrives before DELETE resolves", async () => {
  const api = fakeApi();
  let store;
  api.deleteLaunchpad = async (id) => {
    // Marasi publishes launchpad.deleted before writing the HTTP 200 answer.
    await store.onLaunchpadDeleted({ ID: id });
  };
  store = createLaunchpadStore(api);
  const reported = [];
  const stop = select(store, unsavedDraftCount).subscribe((count) => reported.push(count));

  await store.populate();
  store.updateDraft("a", "GET /edited");
  await store.deleteLaunchpad("a");
  stop();

  assert.deepEqual(reported, [0, 1, 0]);
  let orphaned;
  store.subscribe((s) => (orphaned = s.orphanedDrafts))();
  assert.deepEqual(orphaned, []);
});

test("unsaved Logbook edits are reported as they start and end, and only then", () => {
  const store = writable({ fix: null, session: null });
  const unsaved = (state) => Boolean(state.fix?.dirty || state.session?.dirty);
  const reported = [];
  const stop = select(store, (state) => Boolean(unsaved(state))).subscribe((value) => reported.push(value));
  store.set({ fix: null, session: { dirty: false } });
  store.set({ fix: null, session: { dirty: true } });
  store.set({ fix: { dirty: true }, session: { dirty: true } });
  store.set({ fix: null, session: null });
  stop();
  store.set({ fix: { dirty: true }, session: null });
  assert.deepEqual(reported, [false, true, false]);
});
