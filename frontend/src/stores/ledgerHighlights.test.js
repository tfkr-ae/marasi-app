// Highlights on the Ledger's pairs: one bulk call on the selection, the
// count Marasi returns, and the loaded rows repainted in place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createLedgerStore, tableRows } from "./createLedgerStore.js";
import { HIGHLIGHTS_MIGRATED_KEY, OLD_HIGHLIGHTS, migrateOldHighlights } from "./ledger/highlightMigration.js";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { toRequestEvent, toResponseEvent } from "./trafficApi.js";

// One page of results per query text, newest first; "" is the live view.
function fakeApi({ traffic = [], queries = {}, changed = 0 } = {}) {
  const calls = [];
  const match = (text) => (text === "" ? () => true : queries[text]);
  return {
    calls,
    getExclusion: async () => [],
    hasOwnExclusion: async () => false,
    getSources: async () => ({ sources: [], own: false, supported: true }),
    queryTraffic: async (req) => {
      calls.push(["queryTraffic", req.Query]);
      const items = traffic.filter(match(req.Query)).map((pair) => ({ ...pair }));
      return { Items: items, NextCursor: null, PrevCursor: null, AsOf: "p9", IndexComplete: true, Excluded: { types: [], sources: [] } };
    },
    countTraffic: async () => ({ Count: traffic.length, Capped: false, IndexComplete: true }),
    setHighlight: async (selection, highlight) => {
      calls.push(["setHighlight", selection, highlight]);
      return changed;
    },
  };
}

const pair = (id, extra = {}) => ({ ID: id, Method: "GET", Path: `/${id}`, ...extra });
const highlights = (store) =>
  Object.fromEntries(tableRows(get(store)).map((row) => [row.ID, row.Highlight ?? null]));

test("highlighting the selection makes one bulk call and reports Marasi's count", async () => {
  const ids = Array.from({ length: 10_000 }, (_, i) => `p${i}`);
  const api = fakeApi({ traffic: ids.slice(0, 200).map((id) => pair(id)), changed: 9_998 });
  const store = createLedgerStore(api);
  await store.populate();

  const count = await store.setHighlight({ ids }, 3);

  assert.equal(count, 9_998);
  assert.deepEqual(api.calls.filter(([name]) => name === "setHighlight"), [["setHighlight", { ids }, 3]]);
  assert.ok(tableRows(get(store)).every((row) => row.Highlight === 3));
});

test("highlighting repaints loaded rows in place, even ones that stop matching", async () => {
  const api = fakeApi({
    traffic: [pair("c", { Highlight: 2 }), pair("b", { Highlight: 2 }), pair("a")],
    queries: { "highlight = 2": (p) => p.Highlight === 2 },
    changed: 1,
  });
  const store = createLedgerStore(api);
  await store.populate();
  await store.runQuery("highlight = 2");

  await store.setHighlight({ ids: ["b"] }, 7);

  assert.deepEqual(highlights(store), { c: 2, b: 7 });
  assert.equal(api.calls.filter(([name]) => name === "queryTraffic").length, 2, "no reload");
});

test("None clears the selection's highlights", async () => {
  const api = fakeApi({ traffic: [pair("b", { Highlight: 4 }), pair("a", { Highlight: 1 })], changed: 2 });
  const store = createLedgerStore(api);
  await store.populate();

  const count = await store.setHighlight({ ids: ["a", "b"] }, null);

  assert.equal(count, 2);
  assert.deepEqual(api.calls.at(-1), ["setHighlight", { ids: ["a", "b"] }, null]);
  assert.deepEqual(highlights(store), { b: null, a: null });
});

test("a failed highlight leaves the rows as they were", async () => {
  const api = fakeApi({ traffic: [pair("a", { Highlight: 4 })] });
  api.setHighlight = async () => {
    throw new Error("database is locked");
  };
  const store = createLedgerStore(api);
  await store.populate();

  await assert.rejects(store.setHighlight({ ids: ["a"] }, 2), /locked/);
  assert.deepEqual(highlights(store), { a: 4 });
});

test("highlighting repaints the drawer's pair when a jump opened it outside the loaded rows", async () => {
  const api = fakeApi({ traffic: [pair("b"), pair("a")], changed: 1 });
  api.queryTraffic = async (req) => {
    if (req.Query.startsWith("number")) return { Items: [pair("z", { Number: 9 })], NextCursor: null, AsOf: "p9", IndexComplete: true, Excluded: { types: [], sources: [] } };
    return { Items: [pair("b"), pair("a")], NextCursor: null, PrevCursor: null, AsOf: "p9", IndexComplete: true, Excluded: { types: [], sources: [] } };
  };
  const store = createLedgerStore(api);
  await store.populate();
  await store.sortBy("host");
  await store.goToNumber(9);
  await store.setHighlight({ ids: ["z"] }, 4);
  assert.equal(get(store).focusRow.Highlight, 4);
});

test("migrateOldHighlights converts legacy hex metadata.highlight once per project", async () => {
  const settings = new Map();
  let hasLegacy = true;
  const client = fakeServiceClient({
    [`GET /client-settings/marasi-app/${HIGHLIGHTS_MIGRATED_KEY}`]: () =>
      settings.has(HIGHLIGHTS_MIGRATED_KEY)
        ? { key: HIGHLIGHTS_MIGRATED_KEY, value: settings.get(HIGHLIGHTS_MIGRATED_KEY) }
        : { status: 404, body: { error: "not_found" } },
    [`PUT /client-settings/marasi-app/${HIGHLIGHTS_MIGRATED_KEY}`]: (_q, body) => {
      settings.set(HIGHLIGHTS_MIGRATED_KEY, body.value);
      return { key: HIGHLIGHTS_MIGRATED_KEY, value: body.value };
    },
    "GET /traffic": () => ({ items: hasLegacy ? [{ id: "p1" }] : [], as_of: "p9" }),
    "POST /traffic/bulk/highlight": (_q, body) => ({ count: body.highlight === 1 ? 2 : 0 }),
    "POST /traffic/bulk/metadata": () => ({ count: 2 }),
  });

  const first = await migrateOldHighlights(client);
  assert.deepEqual(first, { ran: true, highlighted: 2, cleared: 2 });
  assert.equal(settings.get(HIGHLIGHTS_MIGRATED_KEY), true);
  const highlightPosts = client.calls.filter((c) => c.path === "/traffic/bulk/highlight");
  assert.equal(highlightPosts.length, OLD_HIGHLIGHTS.length);
  assert.deepEqual(highlightPosts[0].body, {
    selection: { query: 'metadata.highlight = "#EF4444" AND NOT highlight:*', as_of: "p9" },
    highlight: 1,
  });
  const clearPost = client.calls.find((c) => c.path === "/traffic/bulk/metadata");
  assert.deepEqual(clearPost.body, {
    selection: { query: "metadata.highlight:*", as_of: "p9" },
    key: "highlight",
    clear: true,
  });

  // Running again on an already-migrated project is a no-op.
  const callsBefore = client.calls.length;
  const second = await migrateOldHighlights(client);
  assert.deepEqual(second, { ran: false, highlighted: 0, cleared: 0 });
  assert.equal(client.calls.length, callsBefore + 1);
});

test("a highlight an extension's hook sets shows as the row arrives, and its response's replaces it", async () => {
  const store = createLedgerStore(fakeApi({ traffic: [] }));
  await store.populate();
  const request = (id, extra) => store.onRequest(toRequestEvent({ id, number: 1, method: "GET", host: "h.test", path: "/", ...extra }));
  const response = (id, extra) => store.onResponse(toResponseEvent({ id, status_code: 200, content_type: "text/html", ...extra }));
  request("a", { highlight: 3 });
  request("b", { highlight: 3 });
  request("c", {});
  request("d", { highlight: 3 });
  store.flush();
  assert.deepEqual(highlights(store), { a: 3, b: 3, c: null, d: 3 });
  // Marasi leaves the highlight out of a response whose hooks didn't change
  // it, and sends null when one cleared it.
  response("a", {});
  response("b", { highlight: 5 });
  response("c", { highlight: 2 });
  response("d", { highlight: null });
  store.flush();
  assert.deepEqual(highlights(store), { a: 3, b: 5, c: 2, d: null });
});
