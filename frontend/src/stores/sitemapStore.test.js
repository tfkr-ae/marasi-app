import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import {
  createSitemapStore,
  hostCountLabel,
  sitemapRows,
  sitemapScope,
  visibleLevelsOf,
  EXPAND_ALL_LIMIT,
  FETCH_SIZE,
  SCROLL_SETTLE_MS,
  STEP,
  WINDOWS,
  sitemapWindow,
  SITEMAP_SETTLE_MS,
} from "./createSitemapStore.js";

const API = "https://api.acme.test";
const V2 = `${API}/v2`;

function child(name, pairs, { errors = 0, hasChildren = false, matching, inScope } = {}) {
  const segment = name.includes("/", name.indexOf("://") + 3) ? name.slice(name.lastIndexOf("/") + 1) : name;
  const node = { Name: name, Segment: segment, Pairs: pairs, Errors: errors, HasChildren: hasChildren, Matching: matching };
  if (inScope !== undefined) node.InScope = inScope;
  return node;
}

// A Marasi sitemap held in memory: children by node name ("" for the
// origins), busiest first, paged by offset. `matching` holds the children
// query mode returns instead. Calls are recorded in `api.levelCalls`.
function fakeApi({ tree = {}, matching = {}, complete = true } = {}) {
  const api = {
    levelCalls: [],
    tree,
    complete,
    // One call for several nodes: each node's first page, or its cursor's.
    listSitemapLevels: async (request) => {
      api.levelCalls.push(request);
      const source = request.Matching ? matching : api.tree;
      const levels = request.Nodes.map((node) => {
        if (!(node in source) && node !== "") {
          return { Node: node, Children: [], NextCursor: null, Missing: true };
        }
        const all = source[node] ?? [];
        const cursor = request.Cursors?.[node] ?? "";
        const from = cursor ? Number(cursor) : 0;
        const to = from + request.Limit;
        return {
          Node: node,
          Children: all.slice(from, to).map((c) => ({ ...c })),
          NextCursor: to < all.length ? String(to) : null,
          Missing: false,
        };
      });
      return { Levels: levels, Complete: api.complete };
    },
  };
  return api;
}

function many(parent, count, pairsFrom = 1000) {
  return Array.from({ length: count }, (_, i) => child(`${parent}/p${i}`, pairsFrom - i));
}

const LIVE = { query: "", asOf: null, exclusion: [], ready: true };

async function loadedStore(api, context = LIVE) {
  const store = createSitemapStore(api);
  store.setContext(context);
  await store.settled();
  return store;
}

function nodeRows(state, find = "") {
  return sitemapRows(state, find)
    .filter((row) => row.kind === "node")
    .map((row) => `${"  ".repeat(row.depth)}${row.node.Segment}`);
}

test("the origins load once the ledger's first rows have", async () => {
  const api = fakeApi({ tree: { "": [child(API, 5, { hasChildren: true }), child("https://www.acme.test", 2)] } });
  const store = createSitemapStore(api);

  store.setContext({ ...LIVE, ready: false });
  await store.settled();
  assert.equal(api.levelCalls.length, 0);

  store.setContext(LIVE);
  await store.settled();
  assert.deepEqual(nodeRows(get(store)), [API, "https://www.acme.test"]);
  assert.deepEqual(api.levelCalls, [
    { Nodes: [""], Cursors: {}, Limit: FETCH_SIZE, Query: "", AsOf: "", Matching: false, Exclusion: [], Sources: [] },
  ]);
  assert.equal(hostCountLabel(get(store)), "2 hosts");

  // Later reads of the table, such as a new sort, don't read it again.
  store.setContext({ ...LIVE, ready: false });
  store.setContext(LIVE);
  await store.settled();
  assert.equal(api.levelCalls.length, 1);
});

test("the sitemap reads under the ledger's exclusion, not whatever is stored yet", async () => {
  const api = fakeApi({ tree: { "": [child(API, 5)] } });
  const store = await loadedStore(api);
  store.setContext({ ...LIVE, exclusion: ["image/*"] });
  await store.settled();
  assert.deepEqual(api.levelCalls.at(-1).Exclusion, ["image/*"]);
  store.setContext({ ...LIVE, exclusion: ["image/*"], sources: ["armory"] });
  await store.settled();
  assert.deepEqual(api.levelCalls.at(-1).Sources, ["armory"], "a changed source reads the levels again");
});

test("the window is 50 children on the desktop, 25 unfolded and 10 at phone width", () => {
  assert.equal(sitemapWindow({ mobile: false, phoneWidth: false }), 50);
  assert.equal(sitemapWindow({ mobile: true, phoneWidth: false }), 25);
  assert.equal(sitemapWindow({ mobile: true, phoneWidth: true }), 10);
});

test("each level shows its busiest children up to the window, then N more, 50 at a time", async () => {
  const api = fakeApi({ tree: { "": [child(API, 9999, { hasChildren: true })], [API]: many(API, 75) } });
  const store = await loadedStore(api);
  store.setWindow(WINDOWS.phone);

  store.toggle(API);
  await store.settled();
  let rows = sitemapRows(get(store));
  assert.equal(rows.filter((row) => row.kind === "node" && row.depth === 1).length, WINDOWS.phone);
  assert.deepEqual(rows.at(-1), { kind: "more", parent: API, depth: 1, hidden: 65, partial: false });

  store.showMore(API);
  rows = sitemapRows(get(store));
  assert.equal(rows.filter((row) => row.kind === "node" && row.depth === 1).length, WINDOWS.phone + STEP);
  assert.equal(rows.at(-1).hidden, 15);

  store.showMore(API);
  rows = sitemapRows(get(store));
  assert.equal(rows.filter((row) => row.kind === "node" && row.depth === 1).length, 75);
  assert.notEqual(rows.at(-1).kind, "more");
});

test("a layout change resizes every level's window in place, keeping its Show more", async () => {
  const api = fakeApi({ tree: { "": [child(API, 9999, { hasChildren: true })], [API]: many(API, 200) } });
  const store = await loadedStore(api);
  const depth1 = () => sitemapRows(get(store)).filter((row) => row.kind === "node" && row.depth === 1).length;
  store.toggle(API);
  await store.settled();
  assert.equal(depth1(), WINDOWS.desktop);

  store.showMore(API);
  store.setWindow(WINDOWS.unfolded);
  assert.equal(depth1(), WINDOWS.unfolded + STEP);
  store.setWindow(WINDOWS.phone);
  assert.equal(depth1(), WINDOWS.phone + STEP);

  store.clear();
  assert.equal(get(store).window, WINDOWS.phone, "a project switch keeps the layout's window");
});

test("showing more past the loaded children reads the next page by cursor", async () => {
  const api = fakeApi({ tree: { "": [child(API, 9999, { hasChildren: true })], [API]: many(API, FETCH_SIZE + 3) } });
  const store = await loadedStore(api);
  store.toggle(API);
  await store.settled();
  assert.deepEqual(sitemapRows(get(store)).at(-1), { kind: "more", parent: API, depth: 1, hidden: FETCH_SIZE - WINDOWS.desktop, partial: true });

  for (let shown = WINDOWS.desktop; shown <= FETCH_SIZE; shown += STEP) store.showMore(API);
  await store.settled();

  const last = api.levelCalls.at(-1);
  assert.deepEqual(last.Nodes, [API]);
  assert.equal(last.Cursors[API], String(FETCH_SIZE));
  const rows = sitemapRows(get(store));
  assert.equal(rows.filter((row) => row.kind === "node" && row.depth === 1).length, FETCH_SIZE + 3);
});

test("a node's children load when it is first opened, and Collapse all closes every node", async () => {
  const api = fakeApi({
    tree: {
      "": [child(API, 3, { hasChildren: true })],
      [API]: [child(V2, 3, { hasChildren: true })],
      [V2]: [child(`${V2}/users`, 2), child(`${V2}/{int}`, 1)],
    },
  });
  const store = await loadedStore(api);

  store.toggle(API);
  await store.settled();
  store.toggle(V2);
  await store.settled();
  assert.deepEqual(nodeRows(get(store)), [API, "  v2", "    users", "    {int}"]);

  store.toggle(V2);
  store.toggle(V2);
  await store.settled();
  assert.equal(api.levelCalls.filter((call) => call.Nodes.includes(V2)).length, 1);

  store.collapseAll();
  assert.deepEqual(nodeRows(get(store)), [API]);
});

test("the find box keeps nodes whose name matches, with the loaded nodes leading to them", async () => {
  const api = fakeApi({
    tree: {
      "": [child(API, 3, { hasChildren: true }), child("https://www.acme.test", 2, { hasChildren: true })],
      [API]: [child(V2, 3, { hasChildren: true })],
      [V2]: [child(`${V2}/users`, 2), child(`${V2}/orders`, 1)],
      "https://www.acme.test": [child("https://www.acme.test/about", 2)],
    },
  });
  const store = await loadedStore(api);
  store.toggle(API);
  await store.settled();
  store.toggle(V2);
  await store.settled();
  store.collapseAll();

  assert.deepEqual(nodeRows(get(store), "USERS"), [API, "  v2", "    users"]);
  assert.deepEqual(nodeRows(get(store), "www"), ["https://www.acme.test"]);
  assert.deepEqual(nodeRows(get(store), "nothing"), []);
});

test("Matching the query is only in effect while a query runs, with its results' as_of", async () => {
  const api = fakeApi({
    tree: { "": [child(API, 5), child("https://www.acme.test", 2)] },
    matching: { "": [child(API, 1)] },
  });
  const store = await loadedStore(api);
  store.setScope("matching");
  assert.equal(sitemapScope(get(store)), "all");

  store.setContext({ ...LIVE, query: "status_code >= 500", asOf: "pair-9" });
  await store.settled();
  assert.equal(sitemapScope(get(store)), "matching");
  assert.deepEqual(api.levelCalls.at(-1), {
    Nodes: [""], Cursors: {}, Limit: FETCH_SIZE, Query: "status_code >= 500", AsOf: "pair-9", Matching: true, Exclusion: [], Sources: [],
  });
  assert.deepEqual(nodeRows(get(store)), [API]);

  store.setContext(LIVE);
  await store.settled();
  assert.equal(sitemapScope(get(store)), "all");
  assert.equal(api.levelCalls.at(-1).Matching, false);
  assert.deepEqual(nodeRows(get(store)), [API, "https://www.acme.test"]);
});

test("All traffic with a query asks for matching counts and dims nodes without matches", async () => {
  const api = fakeApi({ tree: { "": [child(API, 5, { matching: 2 }), child("https://www.acme.test", 2, { matching: 0 })] } });
  const store = await loadedStore(api, { ...LIVE, query: "note:*", asOf: "pair-3" });

  assert.deepEqual(api.levelCalls.at(-1), { Nodes: [""], Cursors: {}, Limit: FETCH_SIZE, Query: "note:*", AsOf: "pair-3", Matching: false, Exclusion: [], Sources: [] });
  const rows = sitemapRows(get(store)).filter((row) => row.kind === "node");
  assert.deepEqual(
    rows.map((row) => [row.node.Segment, row.matching, row.dimmed]),
    [[API, 2, false], ["https://www.acme.test", 0, true]],
  );
});

test("the open levels reload when the query, its as_of or the exclusion changes, and stale reads are dropped", async () => {
  const api = fakeApi({
    tree: { "": [child(API, 5, { hasChildren: true })], [API]: [child(V2, 5)] },
  });
  const store = await loadedStore(api, { ...LIVE, query: "note:*", asOf: "pair-3" });
  store.toggle(API);
  await store.settled();

  // Live traffic moves the live view's as_of; that alone reloads nothing.
  store.setContext({ ...LIVE, asOf: "pair-4" });
  store.setContext({ ...LIVE, asOf: "pair-5" });
  await store.settled();
  // One call reads every open level.
  assert.deepEqual(api.levelCalls.slice(-1).map((call) => call.Nodes), [["", API]]);
  const levelsBefore = api.levelCalls.length;

  store.setContext({ ...LIVE, asOf: "pair-6" });
  await store.settled();
  assert.equal(api.levelCalls.length, levelsBefore);

  store.setContext({ ...LIVE, asOf: "pair-6", exclusion: ["image/*"] });
  await store.settled();
  assert.equal(api.levelCalls.length, levelsBefore + 1);

  store.setContext({ ...LIVE, query: "note:*", asOf: "pair-6", exclusion: ["image/*"] });
  store.setContext({ ...LIVE, query: "note:*", asOf: "pair-7", exclusion: ["image/*"] });
  await store.settled();
  assert.deepEqual(
    api.levelCalls.slice(-1).map((call) => [call.Nodes, call.AsOf]),
    [[["", API], "pair-7"]],
    "the newest reload's answer is the one shown",
  );
});

test("the header warns while Marasi's sitemap is still building", async () => {
  const api = fakeApi({ tree: { "": [child(API, 5)] }, complete: false });
  const store = await loadedStore(api);
  assert.equal(get(store).complete, false);

  api.complete = true;
  store.reload();
  await store.settled();
  assert.equal(get(store).complete, true);
});

test("the header counts no hosts until the building sitemap places one", async () => {
  const api = fakeApi({ tree: { "": [] }, complete: false });
  const store = await loadedStore(api);
  assert.equal(hostCountLabel(get(store)), "", "no count while none are placed");

  api.tree[""] = [child(API, 5)];
  store.reload();
  await store.settled();
  assert.equal(hostCountLabel(get(store)), "1 host");

  api.tree[""] = [];
  api.complete = true;
  store.reload();
  await store.settled();
  assert.equal(hostCountLabel(get(store)), "0 hosts", "a finished empty sitemap still counts");
});

test("new pairs bump their leaf and its loaded ancestors in All traffic", async () => {
  const api = fakeApi({
    tree: {
      "": [child(API, 5, { hasChildren: true })],
      [API]: [child(V2, 5, { hasChildren: true })],
      [V2]: [child(`${V2}/users`, 4), child(`${V2}/{int}`, 1)],
    },
  });
  const store = await loadedStore(api);
  store.toggle(API);
  await store.settled();
  store.toggle(V2);
  await store.settled();

  store.onRequest({ ID: "a", SitemapNode: `${V2}/{int}` });
  store.onRequest({ ID: "b", SitemapNode: `${V2}/carts` });
  store.onRequest({ ID: "c", SitemapNode: "https://new.acme.test/x" });
  store.flush();

  const counts = sitemapRows(get(store))
    .filter((row) => row.kind === "node")
    .map((row) => `${row.node.Segment} ${row.node.Pairs}${row.node.HasChildren ? "+" : ""}`);
  assert.deepEqual(counts, [`${API} 7+`, "v2 7+", "users 4", "{int} 2", "carts 1", "https://new.acme.test 1+"]);
  assert.equal(hostCountLabel(get(store)), "2 hosts");
});

test("a response bumps its node's 5xx count, and drops a pair the exclusion hides", async () => {
  const api = fakeApi({ tree: { "": [child(API, 5, { hasChildren: true })], [API]: [child(`${API}/a`, 5)] } });
  const store = await loadedStore(api, { ...LIVE, exclusion: ["image/*"] });
  store.toggle(API);
  await store.settled();

  store.onRequest({ ID: "a", SitemapNode: `${API}/a` });
  store.onRequest({ ID: "b", SitemapNode: `${API}/a` });
  store.onResponse({ ID: "a", StatusCode: 503, ContentType: "text/html" });
  store.onResponse({ ID: "b", StatusCode: 200, ContentType: "image/png" });
  store.flush();

  const rows = sitemapRows(get(store)).filter((row) => row.kind === "node");
  assert.deepEqual(rows.map((row) => [row.node.Pairs, row.node.Errors]), [[6, 1], [6, 1]]);
});

test("a hidden source's live pairs never reach the counts", async () => {
  const api = fakeApi({ tree: { "": [child(API, 5)] } });
  const store = await loadedStore(api, { ...LIVE, sources: ["armory"] });
  store.onRequest({ ID: "a", SitemapNode: `${API}/x`, Metadata: { armory_run_id: "r1" } });
  store.onRequest({ ID: "b", SitemapNode: `${API}/x`, Metadata: { launchpad: true } });
  store.onResponse({ ID: "a", StatusCode: 503, ContentType: "text/html" });
  store.flush();
  const { node } = sitemapRows(get(store))[0];
  assert.deepEqual([node.Pairs, node.Errors], [6, 0]);
});

test("live pairs leave Matching the query's snapshot counts alone", async () => {
  const api = fakeApi({ tree: { "": [child(API, 5)] }, matching: { "": [child(API, 1)] } });
  const store = await loadedStore(api, { ...LIVE, query: "note:*", asOf: "pair-1" });
  store.setScope("matching");
  await store.settled();

  store.onRequest({ ID: "a", SitemapNode: `${API}/x` });
  store.flush();

  assert.equal(sitemapRows(get(store))[0].node.Pairs, 1);
});

test("a project switch empties the sitemap until it loads again", async () => {
  const api = fakeApi({ tree: { "": [child(API, 5, { hasChildren: true })], [API]: [child(V2, 5)] } });
  const store = await loadedStore(api);
  store.toggle(API);
  await store.settled();

  store.clear();
  assert.deepEqual(nodeRows(get(store)), []);

  api.tree = { "": [child("https://other.test", 1)] };
  store.setContext(LIVE);
  await store.settled();
  assert.deepEqual(nodeRows(get(store)), ["https://other.test"]);
});

test("a reload reads only the open levels; a closed one reads again when it next opens", async () => {
  const api = fakeApi({
    tree: { "": [child(API, 5, { hasChildren: true })], [API]: [child(V2, 5)] },
  });
  const store = await loadedStore(api);
  store.toggle(API);
  await store.settled();
  store.toggle(API);

  store.reload();
  await store.settled();
  assert.deepEqual(api.levelCalls.at(-1).Nodes, [""]);

  store.toggle(API);
  await store.settled();
  assert.deepEqual(api.levelCalls.at(-1).Nodes, [API]);
  assert.deepEqual(nodeRows(get(store)), [API, "  v2"]);
});

// Holds each read until the test releases it.
function gatedApi(base) {
  const waiting = [];
  const gate = (read) => (request) => new Promise((resolve) => waiting.push(() => resolve(read(request))));
  return {
    levelCalls: base.levelCalls,
    waiting,
    listSitemapLevels: gate(base.listSitemapLevels),
    async releaseAll() {
      while (waiting.length) {
        waiting.shift()();
        await new Promise((r) => setTimeout(r, 0));
      }
    },
  };
}

const TREE = {
  "": [child(API, 5, { hasChildren: true })],
  [API]: [child(V2, 5, { hasChildren: true }), child(`${API}/v1`, 3, { hasChildren: true })],
  [V2]: [child(`${V2}/users`, 4)],
  [`${API}/v1`]: [child(`${API}/v1/items`, 3)],
};

async function openTree(api) {
  const store = createSitemapStore(api);
  store.setContext(LIVE);
  await api.releaseAll();
  for (const name of [API, V2, `${API}/v1`]) {
    store.toggle(name);
    await api.releaseAll();
  }
  return store;
}

test("a reload shows the open levels' old counts as stale until its read lands", async () => {
  const api = gatedApi(fakeApi({ tree: TREE }));
  const store = await openTree(api);
  store.setContext({ ...LIVE, query: "note:*", asOf: "pair-9" });
  const stale = () => sitemapRows(get(store)).filter((r) => r.kind === "node" && r.stale).map((r) => r.node.Segment);
  assert.deepEqual(stale(), [API, "v2", "users", "v1", "items"], "every loaded count is stale until the read lands");
  await api.releaseAll();
  assert.deepEqual(stale(), []);
});

test("showing more of a level doesn't mark its counts stale", async () => {
  const api = fakeApi({ tree: { "": [child(API, 5, { hasChildren: true })], [API]: many(API, FETCH_SIZE + 20) } });
  const store = await loadedStore(api);
  store.toggle(API);
  await store.settled();
  for (let i = 0; i < Math.ceil(FETCH_SIZE / STEP); i++) store.showMore(API);
  assert.ok(sitemapRows(get(store)).every((r) => !r.stale));
  await store.settled();
});

test("a reload reads visible open levels first, leaving off-screen levels stale until scrolled into view", async () => {
  const names = Array.from({ length: 70 }, (_, i) => `${API}/n${i}`);
  const tree = { "": [child(API, 70, { hasChildren: true })], [API]: names.map((n) => child(n, 1, { hasChildren: true })) };
  for (const n of names) tree[n] = [child(`${n}/leaf`, 1)];
  const api = fakeApi({ tree });
  const store = await loadedStore(api);
  store.setWindow(names.length);
  store.toggle(API);
  for (const n of names) store.toggle(n);
  await store.settled();

  // Report a small visible slice at the top of the tree.
  store.setVisible(["", API, names[0], names[1]]);
  const beforeReload = api.levelCalls.length;
  store.setContext({ ...LIVE, query: "note:*", asOf: "pair-9" });
  await store.settled();

  assert.deepEqual(
    api.levelCalls.slice(beforeReload).map((c) => c.Nodes),
    [["", API, names[0], names[1]]],
    "only the roots and visible open levels read on reload",
  );
  const rowFor = (name) => sitemapRows(get(store)).find((r) => r.kind === "node" && r.node.Name === name);
  assert.equal(rowFor(`${names[0]}/leaf`).stale, false, "visible open level is fresh");
  assert.equal(rowFor(`${names[50]}/leaf`).stale, true, "off-screen open level keeps its rows marked stale");

  // Scrolling down lazily fetches only the newly visible stale levels.
  const beforeScroll = api.levelCalls.length;
  store.setVisible(["", names[50], names[51]]);
  await store.settled();
  assert.deepEqual(
    api.levelCalls.slice(beforeScroll).map((c) => c.Nodes),
    [[names[50], names[51]]],
    "already-fresh roots are not reread on scroll",
  );
  assert.equal(rowFor(`${names[50]}/leaf`).stale, false);
  assert.equal(rowFor(`${names[60]}/leaf`).stale, true);

  // If more than 64 open levels are visible at once, they still batch in groups of 64.
  const beforeBig = api.levelCalls.length;
  store.setVisible(["", API, ...names]);
  await store.settled();
  assert.deepEqual(
    api.levelCalls.slice(beforeBig).map((c) => c.Nodes.length),
    [64, 2],
    "remaining 66 stale levels batch in groups of 64",
  );
  assert.ok(sitemapRows(get(store)).every((r) => !r.stale));
});

test("scroll-deferred setVisible coalesces rapid scrolling, and a collapsed dock reloads only roots until reopened", async (t) => {
  const names = Array.from({ length: 10 }, (_, i) => `${API}/n${i}`);
  const tree = { "": [child(API, 10, { hasChildren: true })], [API]: names.map((n) => child(n, 1, { hasChildren: true })) };
  for (const n of names) tree[n] = [child(`${n}/leaf`, 1)];
  const api = fakeApi({ tree });
  const store = await loadedStore(api);
  store.toggle(API);
  for (const n of names) store.toggle(n);
  await store.settled();

  // Dock collapses (unmounts): reload fetches only roots.
  store.setVisible([]);
  const beforeCollapsed = api.levelCalls.length;
  store.setContext({ ...LIVE, query: "note:*", asOf: "pair-9" });
  await store.settled();
  assert.deepEqual(api.levelCalls.slice(beforeCollapsed).map((c) => c.Nodes), [[""]]);

  // Rapid scrolling while stale coalesces to one call for the final viewport.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const beforeScroll = api.levelCalls.length;
  store.setVisible(["", names[1], names[2]], { defer: true });
  t.mock.timers.tick(SCROLL_SETTLE_MS - 1);
  store.setVisible(["", names[7], names[8]], { defer: true });
  t.mock.timers.tick(SCROLL_SETTLE_MS - 1);
  assert.equal(api.levelCalls.length, beforeScroll, "rapid scroll updates wait for settle");
  t.mock.timers.tick(1);
  t.mock.timers.reset();
  await store.settled();

  assert.deepEqual(
    api.levelCalls.slice(beforeScroll).map((c) => c.Nodes),
    [[names[7], names[8]]],
    "only the final scroll viewport is fetched",
  );
});

test("Find, In scope, showMore and offline failures handle stale off-screen levels cleanly", async () => {
  const OTHER = "https://other.test";
  const api = fakeApi({
    tree: {
      "": [
        child(API, 5, { hasChildren: true, inScope: false }),
        child(OTHER, 3, { hasChildren: true, inScope: true }),
      ],
      [API]: [child(V2, 5, { hasChildren: true, inScope: false })],
      [V2]: many(V2, FETCH_SIZE + 5),
      [OTHER]: [child(`${OTHER}/secret`, 3, { inScope: true })],
    },
  });
  const store = await loadedStore(api);
  store.toggle(API);
  store.toggle(V2);
  store.toggle(OTHER);
  await store.settled();

  // Only API is in view during the reload; OTHER and V2 remain stale off screen.
  store.setVisible(["", API]);
  store.setContext({ ...LIVE, query: "note:*", asOf: "pair-9" });
  await store.settled();
  assert.equal(get(store).levels[OTHER].stale, true);
  assert.equal(get(store).levels[V2].stale, true);

  // Switching to In scope (or typing in Find) brings OTHER into visibleRows.
  store.setScope("in_scope");
  const inScopeVisible = visibleLevelsOf(sitemapRows(get(store), "secret"));
  const beforeFind = api.levelCalls.length;
  store.setVisible(inScopeVisible);
  await store.settled();
  assert.deepEqual(api.levelCalls.slice(beforeFind).map((c) => c.Nodes), [[OTHER]]);
  assert.equal(get(store).levels[OTHER].stale, false);

  // showMore on a stale level reads page 1 fresh instead of sending an old cursor.
  const beforeMore = api.levelCalls.length;
  store.showMore(V2);
  await store.settled();
  assert.deepEqual(api.levelCalls[beforeMore].Nodes, [V2]);
  assert.deepEqual(api.levelCalls[beforeMore].Cursors, {});
  assert.equal(get(store).levels[V2].stale, false);

  // An offline failure on a lazy read keeps old counts visibly stale without retry-looping.
  store.setScope("all");
  store.setVisible(["", API]);
  store.setContext({ ...LIVE, query: "status_code >= 500", asOf: "pair-10" });
  await store.settled();
  const realRead = api.listSitemapLevels;
  let failReads = 0;
  api.listSitemapLevels = async () => {
    failReads++;
    throw new Error("offline");
  };
  store.setVisible(["", OTHER]);
  await store.settled();
  assert.equal(failReads, 1);
  assert.equal(get(store).levels[OTHER].failed, true);
  assert.equal(get(store).levels[OTHER].stale, true, "existing counts stay stale after a failed reload");

  // Re-reporting the same viewport does not retry in a loop until an explicit reload.
  store.setVisible(["", OTHER]);
  await store.settled();
  assert.equal(failReads, 1);

  api.listSitemapLevels = realRead;
  store.reload();
  await store.settled();
  assert.equal(get(store).levels[OTHER].failed, false);
  assert.equal(get(store).levels[OTHER].stale, false);
});

test("an older reload's answer arriving after a newer one's is dropped", async () => {
  const api = gatedApi(fakeApi({ tree: TREE, matching: { "": [child(API, 1)] } }));
  const store = await openTree(api);
  store.setContext({ ...LIVE, query: "a:*", asOf: "pair-9" });
  store.setScope("matching");
  // Answer the newer (Matching) read first, then the older one.
  api.waiting.pop()();
  await new Promise((r) => setTimeout(r, 0));
  await api.releaseAll();
  assert.deepEqual(nodeRows(get(store)), [API]);
  assert.deepEqual(sitemapRows(get(store)).filter((r) => r.stale), []);
});

test("sitemap.changed rereads the open levels once a burst settles, keeping what is open", async (t) => {
  const api = fakeApi({
    tree: {
      "": [child(API, 3, { hasChildren: true })],
      [API]: [child(V2, 3, { hasChildren: true })],
      [V2]: [child(`${V2}/users`, 2), child(`${V2}/{int}`, 1)],
    },
  });
  const store = await loadedStore(api);
  store.toggle(API);
  await store.settled();
  store.toggle(V2);
  await store.settled();
  const reads = api.levelCalls.length;

  // Another client deleted the /{int} pair, and the sitemap was rebuilt.
  api.tree[V2] = [child(`${V2}/users`, 2)];
  t.mock.timers.enable({ apis: ["setTimeout"] });
  store.onChanged({ reason: "delete" });
  t.mock.timers.tick(SITEMAP_SETTLE_MS - 1);
  store.onChanged({ reason: "rebuild" });
  t.mock.timers.tick(SITEMAP_SETTLE_MS - 1);
  assert.equal(api.levelCalls.length, reads, "nothing reads while changes keep coming");
  t.mock.timers.tick(1);
  t.mock.timers.reset();
  await store.settled();

  assert.equal(api.levelCalls.length, reads + 1, "one read for the burst");
  assert.deepEqual(nodeRows(get(store)), [API, "  v2", "    users"]);
});

test("In scope filters out-of-scope nodes while keeping ancestors of loaded in-scope descendants", async () => {
  const OTHER = "https://other.test";
  const NOISE = "https://noise.test";
  const api = fakeApi({
    tree: {
      "": [
        child(API, 5, { hasChildren: true, inScope: false }),
        child(OTHER, 3, { hasChildren: true, inScope: true }),
        child(NOISE, 2, { hasChildren: false, inScope: false }),
        child("https://legacy.test", 1), // InScope omitted -> defaults to in scope
      ],
      [API]: [
        child(V2, 5, { hasChildren: true, inScope: false }),
        child(`${API}/private`, 1, { inScope: false }),
      ],
      [V2]: [
        child(`${V2}/public`, 3, { inScope: true }),
        child(`${V2}/internal`, 2, { inScope: false }),
      ],
      [OTHER]: [
        child(`${OTHER}/admin`, 2, { inScope: false }),
        child(`${OTHER}/home`, 1, { inScope: true }),
      ],
    },
  });
  const store = await loadedStore(api);
  store.toggle(API);
  await store.settled();
  store.toggle(V2);
  await store.settled();
  store.toggle(OTHER);
  await store.settled();

  const readsBefore = api.levelCalls.length;
  store.setScope("in_scope");
  assert.equal(sitemapScope(get(store)), "in_scope");
  assert.equal(api.levelCalls.length, readsBefore, "switching between all and in_scope needs no reload");

  assert.deepEqual(nodeRows(get(store)), [
    API,
    "  v2",
    "    public",
    OTHER,
    "  home",
    "https://legacy.test",
  ]);

  // Combining find with In scope excludes out-of-scope matches and keeps in-scope paths.
  assert.deepEqual(nodeRows(get(store), "admin"), []);
  assert.deepEqual(nodeRows(get(store), "public"), [API, "  v2", "    public"]);
  assert.deepEqual(nodeRows(get(store), "other"), [OTHER, "  home"]);
});

test("In scope keeps matching counts while a query runs, and switching from Matching reloads", async () => {
  const api = fakeApi({
    tree: {
      "": [
        child(API, 5, { matching: 2, inScope: true }),
        child("https://noise.test", 4, { matching: 0, inScope: false }),
        child("https://idle.test", 3, { matching: 0, inScope: true }),
      ],
    },
    matching: { "": [child(API, 2, { inScope: true })] },
  });
  const store = await loadedStore(api, { ...LIVE, query: "note:*", asOf: "pair-3" });

  store.setScope("in_scope");
  const rows = sitemapRows(get(store)).filter((r) => r.kind === "node");
  assert.deepEqual(
    rows.map((r) => [r.node.Segment, r.matching, r.dimmed]),
    [[API, 2, false], ["https://idle.test", 0, true]],
  );

  // Switching to Matching reloads, and switching back to In scope reloads again.
  const readsBefore = api.levelCalls.length;
  store.setScope("matching");
  await store.settled();
  assert.equal(api.levelCalls.length, readsBefore + 1);
  assert.equal(api.levelCalls.at(-1).Matching, true);

  store.setScope("in_scope");
  await store.settled();
  assert.equal(api.levelCalls.length, readsBefore + 2);
  assert.equal(api.levelCalls.at(-1).Matching, false);
});

test("live pairs apply in In scope mode and newly arrived nodes default to InScope true", async () => {
  const api = fakeApi({
    tree: {
      "": [child(API, 5, { inScope: true }), child("https://noise.test", 2, { inScope: false })],
    },
  });
  const store = await loadedStore(api);
  store.setScope("in_scope");

  store.onRequest({ ID: "a", SitemapNode: `${API}/users` });
  store.onRequest({ ID: "b", SitemapNode: "https://fresh.acme.test/x" });
  store.flush();

  const rows = sitemapRows(get(store)).filter((r) => r.kind === "node");
  assert.deepEqual(
    rows.map((r) => [r.node.Segment, r.node.Pairs, r.node.InScope]),
    [[API, 6, true], ["https://fresh.acme.test", 1, true]],
  );
});

test("expandSubtree expands a branch and its unvisited descendants level by level without touching siblings", async () => {
  const OTHER = "https://other.test";
  const USERS = `${V2}/users`;
  const ORDERS = `${V2}/orders`;
  const api = fakeApi({
    tree: {
      "": [child(API, 10, { hasChildren: true }), child(OTHER, 5, { hasChildren: true })],
      [API]: [child(V2, 8, { hasChildren: true }), child(`${API}/health`, 2)],
      [V2]: [child(USERS, 5, { hasChildren: true }), child(ORDERS, 3)],
      [USERS]: [child(`${USERS}/{int}`, 5)],
      [OTHER]: [child(`${OTHER}/about`, 5)],
    },
  });
  const store = await loadedStore(api);

  await store.expandSubtree(API);

  assert.deepEqual(nodeRows(get(store)), [
    API,
    "  v2",
    "    users",
    "      {int}",
    "    orders",
    "  health",
    OTHER,
  ]);
  // Sibling origin was never expanded or fetched.
  assert.equal(get(store).open[OTHER], undefined);
  assert.equal(get(store).levels[OTHER], undefined);
});

test("expandSubtree reuses already-loaded levels and only fetches unvisited branches", async () => {
  const USERS = `${V2}/users`;
  const api = fakeApi({
    tree: {
      "": [child(API, 10, { hasChildren: true })],
      [API]: [child(V2, 10, { hasChildren: true })],
      [V2]: [child(USERS, 10, { hasChildren: true })],
      [USERS]: [child(`${USERS}/{int}`, 10)],
    },
  });
  const store = await loadedStore(api);
  // Pre-load API and collapse it.
  store.toggle(API);
  await store.settled();
  store.toggle(API);

  const levelsBefore = api.levelCalls.length;
  await store.expandSubtree(API);

  const fetchedNodes = api.levelCalls.slice(levelsBefore).flatMap((c) => c.Nodes);
  assert.deepEqual(fetchedNodes, [V2, USERS], "already-loaded API level was not re-fetched");
  assert.deepEqual(nodeRows(get(store)), [API, "  v2", "    users", "      {int}"]);
});

test("expandSubtree is strictly bounded to 64 levels per call on a massive subtree", async () => {
  const branches = Array.from({ length: 80 }, (_, i) => `${API}/b${i}`);
  const tree = {
    "": [child(API, 80, { hasChildren: true })],
    [API]: branches.map((b) => child(b, 1, { hasChildren: true })),
  };
  for (const b of branches) {
    tree[b] = [child(`${b}/sub`, 1, { hasChildren: true })];
    tree[`${b}/sub`] = [child(`${b}/sub/leaf`, 1)];
  }
  const api = fakeApi({ tree });
  const store = await loadedStore(api);

  const levelsBefore = api.levelCalls.length;
  await store.expandSubtree(API);

  const openCount = Object.values(get(store).open).filter(Boolean).length;
  const fetchedNodes = api.levelCalls.slice(levelsBefore).flatMap((c) => c.Nodes);
  assert.equal(openCount, 64, "opened levels never exceed MAX_LEVELS (64)");
  assert.equal(fetchedNodes.length, 64, "fetched levels never exceed MAX_LEVELS (64)");
  assert.ok(api.levelCalls.slice(levelsBefore).every((c) => c.Nodes.length <= 64));
});

test("expandSubtree aborts further waves when reload or clear supersedes it", async () => {
  const USERS = `${V2}/users`;
  const api = gatedApi(
    fakeApi({
      tree: {
        "": [child(API, 5, { hasChildren: true })],
        [API]: [child(V2, 5, { hasChildren: true })],
        [V2]: [child(USERS, 5, { hasChildren: true })],
        [USERS]: [child(`${USERS}/{int}`, 5)],
      },
    }),
  );
  const store = createSitemapStore(api);
  store.setContext(LIVE);
  await api.releaseAll();

  const expanding = store.expandSubtree(API);
  // Wave 1 (API) is in flight; clear() bumps generation as on a project switch.
  store.clear();
  await api.releaseAll();
  await expanding;

  assert.deepEqual(get(store).open, {});
  assert.deepEqual(get(store).levels, {});
  assert.equal(api.levelCalls.some((c) => c.Nodes.includes(V2)), false, "wave 2 was never started");
});

test("Expand all opens the hosts, then everything the dock shows below them", async () => {
  const WWW = "https://www.acme.test";
  const api = fakeApi({
    tree: {
      "": [child(API, 9, { hasChildren: true }), child(WWW, 4, { hasChildren: true })],
      [API]: [child(V2, 9, { hasChildren: true })],
      [V2]: [child(`${V2}/users`, 6, { hasChildren: true }), child(`${V2}/orders`, 3)],
      [`${V2}/users`]: [child(`${V2}/users/{int}`, 6)],
      [WWW]: many(WWW, WINDOWS.phone + 1).map((node) => ({ ...node, HasChildren: true })),
    },
  });
  const store = await loadedStore(api);
  store.setWindow(WINDOWS.phone);
  const hosts = [API, "  v2", WWW, ...Array.from({ length: WINDOWS.phone }, (_, i) => `  p${i}`)];
  const all = [API, "  v2", "    users", "      {int}", "    orders", ...hosts.slice(2)];

  store.toggle(API);
  await store.expandAll();
  assert.deepEqual(nodeRows(get(store)), hosts, "one closed host is enough for the first step");
  await store.expandAll();
  assert.deepEqual(nodeRows(get(store)), all);
  assert.equal(get(store).open[`${WWW}/p${WINDOWS.phone}`], undefined, "a child behind Show more stays closed");

  // A second press before the hosts have loaded still opens the rest.
  store.clear();
  store.setWindow(WINDOWS.phone);
  store.setContext(LIVE);
  await store.settled();
  store.expandAll();
  await store.expandAll();
  assert.deepEqual(nodeRows(get(store)), all);
});

test("Expand all opens at most EXPAND_ALL_LIMIT nodes a press, 64 levels a read, and carries on when pressed again", async () => {
  const names = Array.from({ length: EXPAND_ALL_LIMIT + 10 }, (_, i) => `${API}/n${i}`);
  const api = fakeApi({
    tree: { "": [child(API, 1, { hasChildren: true })], [API]: names.map((name) => child(name, 1, { hasChildren: true })) },
  });
  // Every node in one page.
  const read = api.listSitemapLevels;
  api.listSitemapLevels = (request) => read({ ...request, Limit: names.length });
  const store = await loadedStore(api);
  store.setWindow(names.length);
  await store.expandAll();
  const openBelow = () => names.filter((name) => get(store).open[name]).length;

  await store.expandAll();
  assert.equal(openBelow(), EXPAND_ALL_LIMIT);
  assert.ok(api.levelCalls.every((call) => call.Nodes.length <= 64));
  await store.expandAll();
  assert.equal(openBelow(), names.length);
});

test("Collapse all stops an Expand all that is still reading", async () => {
  const api = gatedApi(
    fakeApi({ tree: { "": [child(API, 5, { hasChildren: true })], [API]: [child(V2, 5, { hasChildren: true })], [V2]: [child(`${V2}/users`, 5)] } }),
  );
  const store = createSitemapStore(api);
  store.setContext(LIVE);
  await api.releaseAll();
  store.expandAll();
  await api.releaseAll();

  const expanding = store.expandAll();
  await Promise.resolve();
  store.collapseAll();
  await api.releaseAll();
  await expanding;
  assert.deepEqual(nodeRows(get(store)), [API]);
});

test("sitemapRows marks out-of-scope nodes with in-scope descendants or rule-matched children as partialInScope", async () => {
  const OTHER = "https://other.test";
  const api = fakeApi({
    tree: {
      "": [
        child(API, 5, { hasChildren: true, inScope: false }),
        child(OTHER, 3, { hasChildren: true, inScope: false }),
        child("https://full.test", 2, { inScope: true }),
      ],
      [API]: [
        child(V2, 5, { hasChildren: true, inScope: true }),
        child(`${API}/health`, 1, { inScope: false }),
      ],
    },
  });
  const store = await loadedStore(api);
  store.toggle(API);
  await store.settled();

  const rows = sitemapRows(get(store), "", {
    isPartial: (node) => node.Name === OTHER,
  }).filter((r) => r.kind === "node");

  assert.deepEqual(
    rows.map((r) => [r.node.Name, r.node.InScope, r.partialInScope]),
    [
      [API, false, true],
      [V2, true, false],
      [`${API}/health`, false, false],
      [OTHER, false, true],
      ["https://full.test", true, false],
    ],
  );

  // Collapsed partial origins also stay visible in In scope mode.
  store.setScope("in_scope");
  const inScopeNames = sitemapRows(get(store), "", {
    isPartial: (node) => node.Name === OTHER,
  })
    .filter((r) => r.kind === "node")
    .map((r) => r.node.Name);
  assert.deepEqual(inScopeNames, [API, V2, OTHER, "https://full.test"]);
});

test("In scope mode filters by explicit include predicate regardless of unmatched-in InScope flags", async () => {
  const LINKEDIN = "https://www.linkedin.com";
  const GOOGLE = "https://www.google.com";
  const ACME = "https://api.acme.test";
  // Simulate Unmatched = In: every non-excluded node has inScope: true from the service.
  const api = fakeApi({
    tree: {
      "": [
        child(LINKEDIN, 100, { hasChildren: true, inScope: true }),
        child(GOOGLE, 50, { hasChildren: false, inScope: true }),
        child(ACME, 20, { hasChildren: true, inScope: true }),
        child("https://collapsed-partial.test", 10, { hasChildren: true, inScope: true }),
      ],
      [ACME]: [
        child(`${ACME}/v2`, 12, { inScope: true }),
        child(`${ACME}/health`, 8, { inScope: true }),
      ],
    },
  });
  const store = await loadedStore(api);
  store.toggle(ACME);
  await store.settled();
  store.setScope("in_scope");

  // Only GOOGLE and ACME/v2 match explicit include rules; collapsed-partial has a descendant include rule.
  const includedSet = new Set([GOOGLE, `${ACME}/v2`]);
  const options = {
    isIncluded: (node) => includedSet.has(node.Name),
    hasIncludedDescendant: (node) => node.Name === "https://collapsed-partial.test",
  };

  const rows = sitemapRows(get(store), "", options).filter((r) => r.kind === "node");
  assert.deepEqual(
    rows.map((r) => r.node.Name),
    [GOOGLE, ACME, `${ACME}/v2`, "https://collapsed-partial.test"],
  );

  // Unmatched nodes stay hidden even when Find searches for them in In scope mode.
  assert.deepEqual(
    sitemapRows(get(store), "linkedin", options).filter((r) => r.kind === "node"),
    [],
  );
  assert.deepEqual(
    sitemapRows(get(store), "health", options).filter((r) => r.kind === "node"),
    [],
  );
  assert.deepEqual(
    sitemapRows(get(store), "v2", options)
      .filter((r) => r.kind === "node")
      .map((r) => r.node.Name),
    [ACME, `${ACME}/v2`],
  );
});
