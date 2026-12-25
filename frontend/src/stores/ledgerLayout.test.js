// The Ledger's layout state in the store: the selection the drawer follows,
// the drawer's size, and the sitemap dock's size.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import {
  createLedgerStore,
  drawerKeybindingState,
  focusedPair,
  hiddenByTypeCount,
  isDrawerOpen,
  tableRows,
} from "./createLedgerStore.js";
import { canOpenDrawerMessages, canOpenRowMessages } from "../lib/messages/open.js";
import { timed } from "../lib/testTime.js";

// One page of the live view (oldest first in `liveView`, listed newest
// first without the excluded types), or of a query's `results`.
function fakeApi({ liveView = [], exclusion = [], results = {} } = {}) {
  const listed = () =>
    [...liveView].reverse().filter((pair) => !exclusion.includes(pair.ContentType));
  return {
    getExclusion: async () => [...exclusion],
    hasOwnExclusion: async () => true,
    setExclusion: async (types) => {
      exclusion = [...types];
    },
    queryTraffic: async ({ Query }) =>
      Query === ""
        ? { Items: listed().map((pair) => ({ ...pair })), NextCursor: null, AsOf: "z" }
        : results[Query] ?? { Items: [], NextCursor: null, IndexComplete: true },
    countTraffic: async (query, after, { IgnoreExclusion } = {}) => ({
      Count: query === "" ? (IgnoreExclusion ? liveView.length : listed().length) : 0,
      Capped: false,
    }),
  };
}

const pair = (id, extra = {}) => ({ ID: id, Method: "GET", Path: `/${id}`, ...extra });

async function storeWith(liveView, options = {}) {
  const store = createLedgerStore(fakeApi({ liveView, ...options }));
  await store.populate();
  return store;
}

test("selecting a shown pair opens the drawer on it; clearing the selection closes it", async () => {
  const store = await storeWith([pair("a"), pair("b")]);
  assert.equal(isDrawerOpen(get(store)), false);

  store.selectPair("a");
  assert.equal(isDrawerOpen(get(store)), true);
  assert.equal(focusedPair(get(store)).ID, "a");

  store.clearSelection();
  assert.equal(isDrawerOpen(get(store)), false);
  assert.equal(focusedPair(get(store)), undefined);
});

const ids = (rows) => rows.map((row) => row.ID);

test("the table lists the live view newest first without the types the exclusion hides", async () => {
  const store = await storeWith(
    [
      pair("a", { ContentType: "text/html" }),
      pair("b", { ContentType: "image/png" }),
      pair("c", { ContentType: "application/json" }),
    ],
    { exclusion: ["image/png"] },
  );
  assert.deepEqual(ids(tableRows(get(store))), ["c", "a"]);
  assert.equal(hiddenByTypeCount(get(store)), 1);
});

test("the table lists query results as marasi returns them; with no exclusion none are hidden", async () => {
  const store = await storeWith([pair("a"), pair("b")], {
    results: { x: { Items: [pair("b"), pair("a")], NextCursor: null, IndexComplete: true } },
  });
  await store.runQuery("x");
  assert.deepEqual(ids(tableRows(get(store))), ["b", "a"]);
  assert.equal(hiddenByTypeCount(get(store)), 0);
});

test("next and previous move the selection down and up the table and stop at its ends", async () => {
  const store = await storeWith([pair("a"), pair("b"), pair("c")]);
  // The table reads c, b, a.
  store.stepSelection(1);
  assert.equal(get(store).selection.focus, "c", "with nothing selected, next starts at the top");
  store.stepSelection(1);
  assert.equal(get(store).selection.focus, "b");
  store.stepSelection(1);
  store.stepSelection(1);
  assert.equal(get(store).selection.focus, "a", "the bottom row stays selected");
  store.stepSelection(-1);
  assert.equal(get(store).selection.focus, "b");

  store.clearSelection();
  store.stepSelection(-1);
  assert.equal(get(store).selection.focus, "a", "with nothing selected, previous starts at the bottom");
});

test("the drawer closes when its pair leaves the table, and stays while it remains", async () => {
  const store = await storeWith([pair("a"), pair("b", { ContentType: "text/css" })], {
    results: { a: { Items: [pair("a")], NextCursor: null, IndexComplete: true } },
  });
  store.selectPair("a");
  await store.runQuery("a");
  assert.equal(get(store).selection.focus, "a", "the query still lists it");

  await store.clearQuery();
  store.selectPair("b");
  await store.saveExclusion(["text/css"]);
  assert.equal(isDrawerOpen(get(store)), false, "the exclusion hides it");
});

test("a response for the selected pair is kept for the drawer until another pair is selected", async () => {
  const store = await storeWith([pair("a"), pair("b")]);
  store.selectPair("a");
  store.onResponse({ ID: "b", StatusCode: 404 });
  assert.equal(get(store).selection.incomingResponse, null);
  store.onResponse({ ID: "a", StatusCode: 200 });
  assert.equal(get(store).selection.incomingResponse.StatusCode, 200);
  store.selectPair("b");
  assert.equal(get(store).selection.incomingResponse, null);
});

test("the drawer takes 42% of the table area at first and resizes between 15% and 85%", () => {
  const store = createLedgerStore(fakeApi());
  assert.equal(get(store).layout.drawer.split, 0.42);
  store.setDrawerSplit(0.6);
  assert.equal(get(store).layout.drawer.split, 0.6);
  store.setDrawerSplit(0.99);
  assert.equal(get(store).layout.drawer.split, 0.85);
  store.setDrawerSplit(0.01);
  assert.equal(get(store).layout.drawer.split, 0.15);
});

test("maximising toggles while a pair is selected, and clearing the selection restores the table", async () => {
  const store = await storeWith([pair("a")]);
  store.toggleDrawerMaximised();
  assert.equal(get(store).layout.drawer.maximised, false, "no drawer, nothing to maximise");
  store.selectPair("a");
  store.toggleDrawerMaximised();
  assert.equal(get(store).layout.drawer.maximised, true);
  store.toggleDrawerMaximised();
  assert.equal(get(store).layout.drawer.maximised, false);
  store.toggleDrawerMaximised();
  store.clearSelection();
  assert.equal(get(store).layout.drawer.maximised, false);
});

test("the dock starts open at 320px; its width and collapsed state are kept", () => {
  const store = createLedgerStore(fakeApi());
  assert.deepEqual(get(store).layout.dock, { width: 320, collapsed: false });
  store.setDock({ width: 400, collapsed: true });
  assert.deepEqual(get(store).layout.dock, { width: 400, collapsed: true });
  // The dock component reads and writes it as a store of its own.
  store.dockState.set({ width: 300, collapsed: false });
  assert.deepEqual(get(store.dockState), { width: 300, collapsed: false });
});

test("the drawer and dock layout outlast a project switch; the selection doesn't", async () => {
  const store = await storeWith([pair("a")]);
  store.selectPair("a");
  store.setDrawerSplit(0.3);
  store.toggleDrawerMaximised();
  store.setDock({ width: 280, collapsed: true });
  store.clear();
  const state = get(store);
  assert.equal(isDrawerOpen(state), false);
  assert.equal(state.layout.drawer.split, 0.3);
  assert.deepEqual(state.layout.dock, { width: 280, collapsed: true });
});

test("the keybinding drawer state says whether the drawer is open and what the pair is", async () => {
  const store = await storeWith([
    pair("a", { StatusCode: 101, ContentType: "", Metadata: { protocol: "websocket" } }),
  ]);
  assert.deepEqual(drawerKeybindingState(get(store)), { open: false, meta: null });
  store.selectPair("a");
  assert.deepEqual(drawerKeybindingState(get(store)), {
    open: true,
    meta: {
      metadata: { protocol: "websocket" },
      response: { StatusCode: 101, ContentType: "" },
      incomingResponse: null,
      streamed: null,
    },
  });
});

test("the keybinding drawer state carries a streamed pair's streamed state", async () => {
  const streamed = { request: { framing: "grpc", ending: null }, response: null };
  const store = await storeWith([pair("a", { Streamed: streamed })]);
  store.selectPair("a");
  assert.deepEqual(drawerKeybindingState(get(store)).meta.streamed, streamed);
});

test("from a service without streamed on rows, Open messages waits for the pair's full read to show its streamed metadata", async () => {
  // An older service: the row carries no streamed state.
  const store = await storeWith([pair("a"), pair("b")]);
  store.selectPair("a");
  assert.equal(canOpenDrawerMessages(drawerKeybindingState(get(store)).meta), false);

  // A full read without streamed metadata changes nothing.
  store.noteFullRead("a", { Metadata: {} });
  assert.equal(canOpenDrawerMessages(drawerKeybindingState(get(store)).meta), false);

  store.noteFullRead("a", { Metadata: { streamed: { response: { framing: "grpc", messages: 2, ending: "complete" } } } });
  assert.equal(canOpenDrawerMessages(drawerKeybindingState(get(store)).meta), true);
  assert.equal(canOpenRowMessages(focusedPair(get(store)), { streamedRead: get(store).streamedRead }), true);

  // Another pair's read is its own.
  store.selectPair("b");
  assert.equal(canOpenDrawerMessages(drawerKeybindingState(get(store)).meta), false);
  assert.equal(canOpenRowMessages(focusedPair(get(store)), { streamedRead: get(store).streamedRead }), false);
});

test("the drawer's details column starts collapsed and stays as left across closing, reopening and a project switch", async () => {
  const store = await storeWith([pair("a"), pair("b")]);
  assert.equal(get(store).layout.drawer.expanded, false);
  store.selectPair("a");
  store.setDrawerExpanded(true);
  store.clearSelection();
  store.selectPair("b");
  assert.equal(get(store).layout.drawer.expanded, true, "closing and reopening keeps it");
  store.clear();
  assert.equal(get(store).layout.drawer.expanded, true, "a project switch keeps it");
  store.setDrawerExpanded(false);
  assert.equal(get(store).layout.drawer.expanded, false);
});

test("the drawer's left and right rails start collapsed, toggle independently, and outlast closing, reopening and project switches", async () => {
  const store = await storeWith([pair("a"), pair("b")]);
  assert.equal(get(store).layout.drawer.leftExpanded, false);
  assert.equal(get(store).layout.drawer.rightExpanded, false);

  store.selectPair("a");
  store.setDrawerLeftExpanded(true);
  assert.equal(get(store).layout.drawer.leftExpanded, true);
  assert.equal(get(store).layout.drawer.expanded, true);
  assert.equal(get(store).layout.drawer.rightExpanded, false, "expanding left leaves right collapsed");

  store.setDrawerRightExpanded(true);
  assert.equal(get(store).layout.drawer.leftExpanded, true, "expanding right keeps left open");
  assert.equal(get(store).layout.drawer.rightExpanded, true);

  store.setDrawerLeftExpanded(false);
  assert.equal(get(store).layout.drawer.leftExpanded, false);
  assert.equal(get(store).layout.drawer.expanded, false);
  assert.equal(get(store).layout.drawer.rightExpanded, true, "collapsing left leaves right open");

  // Both open survive closing/reopening the drawer and switching projects.
  store.setDrawerLeftExpanded(true);
  store.clearSelection();
  store.selectPair("b");
  assert.equal(get(store).layout.drawer.leftExpanded, true, "closing and reopening keeps leftExpanded");
  assert.equal(get(store).layout.drawer.rightExpanded, true, "closing and reopening keeps rightExpanded");

  store.clear();
  assert.equal(get(store).layout.drawer.leftExpanded, true, "a project switch keeps leftExpanded");
  assert.equal(get(store).layout.drawer.rightExpanded, true, "a project switch keeps rightExpanded");

  store.setDrawerRightExpanded(false);
  assert.equal(get(store).layout.drawer.leftExpanded, true, "collapsing right leaves left open");
  assert.equal(get(store).layout.drawer.rightExpanded, false);
});

test("the selected pair's live response gains its body from the full pair, for the drawer", async () => {
  let release;
  const read = new Promise((resolve) => (release = resolve));
  const reads = [];
  const store = createLedgerStore({
    ...fakeApi({ liveView: [pair("a"), pair("b")] }),
    getRawDetails: async (id) => {
      reads.push(id);
      await read;
      return { Response: { ID: id, StatusCode: 200, Raw: "HTTP/1.1 200 OK\r\n\r\nhi" } };
    },
  });
  await store.populate();
  store.selectPair("a");
  // The stream's response carries no body: the drawer has the status at once.
  store.onResponse({ ID: "a", StatusCode: 200, RespondedAt: "t2" });
  assert.equal(get(store).selection.incomingResponse.StatusCode, 200);
  assert.deepEqual(reads, ["a"]);
  release();
  await store.settled();
  const incoming = get(store).selection.incomingResponse;
  assert.equal(incoming.Raw, "HTTP/1.1 200 OK\r\n\r\nhi");
  assert.equal(incoming.RespondedAt, "t2");

  // Another pair's response reads nothing.
  store.onResponse({ ID: "b", StatusCode: 500 });
  assert.deepEqual(reads, ["a"]);
});

timed("a response announced before Marasi has stored it is read again", async () => {
  let reads = 0;
  const store = createLedgerStore({
    ...fakeApi({ liveView: [pair("a")] }),
    getRawDetails: async (id) => {
      reads += 1;
      return { Response: { ID: id, StatusCode: reads < 3 ? -1 : 200, Raw: reads < 3 ? "" : "HTTP/1.1 200 OK\r\n\r\nhi" } };
    },
  });
  await store.populate();
  store.selectPair("a");
  store.onResponse({ ID: "a", StatusCode: 200 });
  await store.settled();
  assert.equal(get(store).selection.incomingResponse.Raw, "HTTP/1.1 200 OK\r\n\r\nhi");
  assert.equal(reads, 3);
});

test("a response's body is read again only on the connection that announced it", async () => {
  let bound = 0;
  const links = [];
  const reads = [];
  const store = createLedgerStore({
    ...fakeApi({ liveView: [pair("a")] }),
    bind: () => {
      const mine = bound;
      const link = { live: () => mine === bound };
      links.push(link);
      return link;
    },
    getRawDetails: async (id, { link } = {}) => {
      reads.push(link);
      // Another connection, whose pair has the same id, before the retry.
      if (reads.length === 1) bound++;
      return { Response: { ID: id, Raw: reads.length === 1 ? "" : "HTTP/1.1 200 OK\r\n\r\nanother's" } };
    },
  });
  await store.populate();
  store.selectPair("a");
  const before = links.length;
  store.onResponse({ ID: "a", StatusCode: 200 });
  await store.settled();
  assert.deepEqual(reads, [links[before]]);
  assert.equal(get(store).selection.incomingResponse.Raw, undefined);
});

test("a body read for a pair the drawer has left is dropped", async () => {
  let release;
  const read = new Promise((resolve) => (release = resolve));
  const store = createLedgerStore({
    ...fakeApi({ liveView: [pair("a"), pair("b")] }),
    getRawDetails: async () => {
      await read;
      return { Response: { Raw: "late" } };
    },
  });
  await store.populate();
  store.selectPair("a");
  store.onResponse({ ID: "a", StatusCode: 200 });
  store.selectPair("b");
  release();
  await store.settled();
  assert.equal(get(store).selection.incomingResponse, null);
});
