import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import {
  countLabel,
  createLedgerStore,
  focusedPair,
  hiddenCount,
  selectedPairs,
  selectionSpec,
  indexWarning,
  isLiveNewestFirst,
  isQueryActive,
  newMatchesKind,
  NEW_MATCHES_DELAY_MS,
  NEW_MATCHES_MAX_WAIT_MS,
  PAGE_SIZE,
  QUERY_DELAY_MS,
  MAX_WINDOW_ROWS,
  RETRY_MAX_MS,
  tableRows,
  EVENT_SETTLE_MS,
} from "./createLedgerStore.js";
import { LANE_GROUPS } from "../lib/ledger/matchedIn.js";
import { sourceOf } from "../lib/ledger/sources.js";

// Pair IDs sort by capture time, as Marasi's UUIDv7 ids do.
const idOf = (n) => `p${String(n).padStart(6, "0")}`;
const pair = (n, extra = {}) => ({
  ID: idOf(n),
  Number: n,
  Method: "GET",
  Host: "api.acme.test",
  Path: `/${n}`,
  StatusCode: 200,
  ContentType: "application/json",
  Length: "10",
  ...extra,
});
const pairs = (count, extra = () => ({})) =>
  Array.from({ length: count }, (_, i) => pair(i + 1, extra(i + 1)));

// Pairs an Armory run and a launch sent, marked as Marasi marks them.
const armory = (n, extra = {}) => pair(n, { Metadata: { armory_run_id: "r1" }, ...extra });
const launched = (n, extra = {}) => pair(n, { Metadata: { launchpad: true }, ...extra });

const SORT_KEYS = {
  number: (p) => p.Number,
  requested_at: (p) => p.ID,
  method: (p) => p.Method,
  host: (p) => p.Host,
  path: (p) => p.Path,
  status_code: (p) => (p.StatusCode > 0 ? p.StatusCode : undefined),
  content_type: (p) => p.ContentType || undefined,
  length: (p) => (p.Length === "" || p.Length == null ? undefined : Number(p.Length)),
};

function hides(exclusion, type) {
  const t = (type ?? "").split(";")[0].trim().toLowerCase();
  if (!t) return false;
  return exclusion.some((v) => v === t || (v.endsWith("/*") && t.startsWith(v.slice(0, -1))));
}

// An in-memory Marasi: ListTraffic's sort, opaque cursors bound to their
// sort, as_of snapshots and both directions, and CountTraffic. Queries are
// predicates by query text; "bad" is invalid. Calls are recorded.
// The project keeps its own exclusion once `exclusion` is set; until then it
// follows `defaultExclusion`. `counts` holds canned CountTraffic results by
// query, or an Error to throw. The project hides `sources` too, the default
// until setSources gives it its own; null stands for a Marasi without the
// option.
function fakeApi({
  traffic = [],
  exclusion = undefined,
  defaultExclusion = [],
  sources = [],
  queries = {},
  typeCounts = { Counts: [], Complete: { sitemap: true } },
  counts = {},
} = {}) {
  const calls = [];
  let ownExclusion = exclusion;
  let ownSources = false;
  let defaultSources = sources ?? ["armory"];
  const excluded = () => ownExclusion ?? defaultExclusion;
  const leaves = (req) =>
    req.IgnoreExclusion ? { types: [], sources: [] } : (req.Exclusion ?? { types: [...excluded()], sources: [...(sources ?? [])] });
  const left = (p, req) => hides(leaves(req).types, p.ContentType) || leaves(req).sources.includes(sourceOf(p.Metadata));
  const db = traffic.map((p) => ({ ...p }));
  const newest = () => db.reduce((max, p) => (p.ID > max ? p.ID : max), "");
  // Query text: "" for every pair, a key of `queries`, or either with a
  // pair-number condition, as the jump to a request reads them.
  const predicate = (text) => {
    if (text === "") return () => true;
    if (queries[text]) return queries[text];
    const m = /^(?:\((.*)\) AND )?number (<=|>=|<|>|=) (\d+)$/.exec(text);
    if (!m) return queries[text];
    const base = predicate(m[1] ?? "");
    const n = Number(m[3]);
    const test = { "<=": (x) => x <= n, ">=": (x) => x >= n, "<": (x) => x < n, ">": (x) => x > n, "=": (x) => x === n }[m[2]];
    return (p) => base(p) && test(p.Number);
  };

  function listed(req) {
    const [field, dir] = (req.OrderBy || "number desc").split(" ");
    const sign = dir === "desc" ? -1 : 1;
    const key = SORT_KEYS[field];
    const asOf = req.AsOf || newest();
    const match = predicate(req.Query);
    const rows = db.filter(
      (p) => p.ID <= asOf && match(p) && !left(p, req),
    );
    const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    const valued = rows.filter((p) => key(p) !== undefined);
    const unvalued = rows.filter((p) => key(p) === undefined);
    valued.sort((a, b) => sign * (cmp(key(a), key(b)) || cmp(a.ID, b.ID)));
    unvalued.sort((a, b) => sign * cmp(a.ID, b.ID));
    return { list: [...valued, ...unvalued], sortName: `${field}${dir === "desc" ? " desc" : ""}`, asOf };
  }

  const api = {
    calls,
    db,
    capture(p) {
      db.push({ ...p });
    },
    getExclusion: async () => [...excluded()],
    hasOwnExclusion: async () => ownExclusion !== undefined,
    setExclusion: async (types) => {
      calls.push(["setExclusion", types]);
      ownExclusion = [...types];
    },
    resetExclusion: async () => {
      calls.push(["resetExclusion"]);
      ownExclusion = undefined;
    },
    getDefaultExclusion: async () => [...defaultExclusion],
    setDefaultExclusion: async (types) => {
      calls.push(["setDefaultExclusion", types]);
      defaultExclusion = [...types];
    },
    getSources: async () => ({ sources: [...(sources ?? [])], own: ownSources, supported: sources !== null }),
    setSources: async (list) => {
      calls.push(["setSources", list]);
      sources = [...list];
      ownSources = true;
    },
    resetSources: async () => {
      calls.push(["resetSources"]);
      if (sources) sources = [...defaultSources];
      ownSources = false;
    },
    getDefaultSources: async () => [...defaultSources],
    setDefaultSources: async (list) => {
      calls.push(["setDefaultSources", list]);
      defaultSources = [...list];
      if (sources && !ownSources) sources = [...list];
    },
    countContentTypes: async () => {
      calls.push(["countContentTypes"]);
      return typeof typeCounts === "function" ? typeCounts() : typeCounts;
    },
    queryTraffic: async (req) => {
      calls.push(["queryTraffic", { ...req }]);
      if (req.Query === "bad") return { QueryError: { Message: "expected a value", Position: 3 } };
      const { list, sortName, asOf } = listed(req);
      const at = (cursor) => {
        const [sort, id] = cursor.split("|");
        if (sort !== sortName) throw new Error("invalid cursor");
        return list.findIndex((p) => p.ID === id);
      };
      const cursorAt = (p) => `${sortName}|${p.ID}`;
      let rows;
      let hasMore;
      if (req.Direction === "backward") {
        const end = req.Cursor ? at(req.Cursor) : list.length;
        const begin = Math.max(0, end - req.Limit);
        rows = list.slice(begin, end);
        hasMore = begin > 0;
      } else {
        const start = req.Cursor ? at(req.Cursor) + 1 : 0;
        rows = list.slice(start, start + req.Limit);
        hasMore = start + req.Limit < list.length;
      }
      const first = rows.length ? cursorAt(rows[0]) : req.Cursor || null;
      const last = rows.length ? cursorAt(rows.at(-1)) : req.Cursor || null;
      const given = Boolean(req.Cursor);
      const backward = req.Direction === "backward";
      return {
        Items: rows.map((p) => ({ ...p })),
        NextCursor: backward ? (given ? last : null) : hasMore ? last : null,
        PrevCursor: backward ? (hasMore ? first : null) : given ? first : null,
        AsOf: asOf,
        IndexComplete: true,
        Excluded: leaves(req),
      };
    },
    newestID: async () => newest(),
    countTraffic: async (query, after, options = {}) => {
      const req = { Query: query, After: after, ...options };
      calls.push(["countTraffic", req]);
      const canned = counts[query];
      if (canned instanceof Error) throw canned;
      if (canned) return canned;
      if (req.Query === "bad") return { QueryError: { Message: "expected a value", Position: 3 } };
      const match = predicate(req.Query);
      const count = db.filter(
        (p) =>
          match(p) &&
          !left(p, req) &&
          (!req.AsOf || p.ID <= req.AsOf) &&
          (!req.After || p.ID > req.After),
      ).length;
      return { Count: Math.min(count, 100000), Capped: count > 100000, IndexComplete: true };
    },
  };
  return api;
}

const turn = () => new Promise((resolve) => setImmediate(resolve));
const ids = (state) => tableRows(state).map((row) => row.ID);
const pageCalls = (api) => api.calls.filter((c) => c[0] === "queryTraffic").map((c) => c[1]);
const countCalls = (api) => api.calls.filter((c) => c[0] === "countTraffic").map((c) => c[1]);

// Scrolls the table so rows first..last are in view, then waits for the
// loads that triggers.
async function scrollTo(store, first, last = first + 30) {
  store.setViewport({ first, last, atTop: first === 0 });
  await store.settled();
}

test("the live view loads its first page newest first, then the count", async () => {
  const api = fakeApi({ traffic: pairs(3) });
  const store = createLedgerStore(api);
  const loading = store.populate();
  assert.equal(countLabel(get(store)), "…");
  await loading;

  const state = get(store);
  assert.deepEqual(ids(state), [idOf(3), idOf(2), idOf(1)]);
  assert.equal(countLabel(state), "3 in the live view");
  assert.equal(state.results.asOf, idOf(3));
  assert.deepEqual(pageCalls(api)[0], {
    Query: "",
    OrderBy: "number desc",
    Cursor: "",
    Direction: "forward",
    AsOf: "",
    Limit: PAGE_SIZE,
  });
  assert.equal(store.pairNumber(idOf(3)), 3, "a pair's number is Marasi's pair number");
  assert.equal(store.pairNumber("missing"), "?");
});

test("scrolling down loads later pages under the first page's as_of", async () => {
  const api = fakeApi({ traffic: pairs(PAGE_SIZE * 2 + 5) });
  const store = createLedgerStore(api);
  await store.populate();
  const asOf = get(store).results.asOf;
  api.capture(pair(9999));

  await scrollTo(store, PAGE_SIZE - 20);
  await scrollTo(store, PAGE_SIZE * 2 - 20);

  const state = get(store);
  assert.equal(tableRows(state).length, PAGE_SIZE * 2 + 5);
  assert.ok(!ids(state).includes(idOf(9999)), "the new pair stays out of the snapshot");
  assert.equal(state.results.hasAfter, false);
  const later = pageCalls(api).slice(1);
  assert.equal(later.length, 2);
  assert.ok(later.every((req) => req.AsOf === asOf && req.Direction === "forward" && req.Cursor));
});

test("far pages are dropped while scrolling, and load again backward on the way up", async () => {
  const total = PAGE_SIZE * 12;
  const api = fakeApi({ traffic: pairs(total) });
  const store = createLedgerStore(api);
  await store.populate();

  // Scroll down a page at a time; the window follows the viewport.
  for (let step = 0; step < 11; step++) {
    const rows = tableRows(get(store));
    await scrollTo(store, rows.length - 40);
    assert.ok(rows.length <= MAX_WINDOW_ROWS + PAGE_SIZE, "the window stays bounded");
  }
  let state = get(store);
  assert.equal(state.results.hasBefore, true, "the top pages were dropped");
  assert.ok(tableRows(state).length <= MAX_WINDOW_ROWS);
  const top = tableRows(state)[0].ID;
  const topNumber = store.pairNumber(top);
  assert.equal(topNumber, Number(top.slice(1)), "numbers are the pairs' own, wherever the window is");

  // Back up: the dropped pages come back, backward, without duplicates.
  const asOf = state.results.asOf;
  for (let step = 0; step < 12 && get(store).results.hasBefore; step++) {
    await scrollTo(store, 0);
  }
  state = get(store);
  assert.equal(state.results.hasBefore, false);
  assert.equal(tableRows(state)[0].ID, idOf(total));
  assert.equal(new Set(ids(state)).size, tableRows(state).length);
  const backward = pageCalls(api).filter((req) => req.Direction === "backward");
  assert.ok(backward.length > 0);
  assert.ok(backward.every((req) => req.AsOf === asOf && req.Cursor));
});

test("sorting by a column reloads from the top under its order_by, and the sort persists", async () => {
  const traffic = [
    pair(1, { Host: "b.test" }),
    pair(2, { Host: "c.test" }),
    pair(3, { Host: "a.test" }),
  ];
  const api = fakeApi({ traffic });
  const store = createLedgerStore(api);
  await store.populate();
  const reset = get(store).results.reset;

  await store.sortBy("host");
  assert.deepEqual(ids(get(store)), [idOf(3), idOf(1), idOf(2)]);
  assert.ok(get(store).results.reset > reset, "the table goes back to the top");
  assert.deepEqual(get(store).sort, { field: "host", desc: false });
  let last = pageCalls(api).at(-1);
  assert.equal(last.OrderBy, "host");
  assert.equal(last.Cursor, "", "a cursor only works with its sort");
  assert.equal(last.AsOf, "");

  await store.sortBy("host");
  assert.deepEqual(ids(get(store)), [idOf(2), idOf(1), idOf(3)]);
  assert.equal(pageCalls(api).at(-1).OrderBy, "host desc");

  // # and Time are one order, newest first by default.
  await store.sortBy("requested_at");
  assert.deepEqual(get(store).sort, { field: "requested_at", desc: true });

  await store.sortBy("status_code");
  store.clear();
  assert.deepEqual(get(store).sort, { field: "status_code", desc: false });
});

test("a re-sort keeps the results' count rather than counting them again, until a change", async () => {
  const api = fakeApi({ traffic: [pair(1, { Host: "b.test" }), pair(2, { Host: "a.test" })] });
  const store = createLedgerStore(api);
  await store.populate();
  await store.settled();
  const counted = countCalls(api).length;
  assert.ok(counted > 0, "the first read counts");

  await store.sortBy("host");
  await store.sortBy("host");
  await store.settled();
  assert.equal(countCalls(api).length, counted, "a sort only reorders: no new count");
  assert.equal(get(store).results.count.count, 2);

  store.forgetCount();
  await store.sortBy("number");
  await store.settled();
  assert.ok(countCalls(api).length > counted, "after a change, the next sort counts again");

  const before = countCalls(api).length;
  await store.reload();
  await store.settled();
  assert.ok(countCalls(api).length > before, "any other reload still counts");
});

test("a pending pair sorts last both ways and moves once its response arrives", async () => {
  const traffic = [pair(1, { StatusCode: 500 }), pair(2, { StatusCode: -1, ContentType: "", Length: "" }), pair(3, { StatusCode: 200 })];
  const api = fakeApi({ traffic });
  const store = createLedgerStore(api);
  await store.populate();
  await store.sortBy("status_code");
  assert.deepEqual(ids(get(store)), [idOf(3), idOf(1), idOf(2)]);
  await store.sortBy("status_code");
  assert.deepEqual(ids(get(store)), [idOf(1), idOf(3), idOf(2)]);

  // The response fills the row in where it is.
  api.db[1].StatusCode = 404;
  store.onResponse({ ID: idOf(2), StatusCode: 404, Status: "404 Not Found" });
  store.flush();
  assert.deepEqual(ids(get(store)), [idOf(1), idOf(3), idOf(2)]);
  assert.equal(tableRows(get(store))[2].StatusCode, 404);

  // The next read sorts it by its status.
  await store.sortBy("status_code");
  assert.deepEqual(ids(get(store)), [idOf(3), idOf(2), idOf(1)]);
});

test("in the newest-first live view at the top, new pairs appear at the top", async () => {
  const api = fakeApi({ traffic: pairs(2) });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 0);
  assert.equal(newMatchesKind(get(store)), "top");

  api.capture(pair(3));
  store.onRequest(pair(3, { StatusCode: 0, ContentType: "" }));
  store.flush();
  const state = get(store);
  assert.deepEqual(ids(state), [idOf(3), idOf(2), idOf(1)]);
  assert.equal(countLabel(state), "3 in the live view");
});

test("a request event that arrives twice joins the top once", async () => {
  const api = fakeApi({ traffic: pairs(2) });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 0);
  api.capture(pair(3));
  store.onRequest(pair(3, { StatusCode: 0, ContentType: "" }));
  store.onRequest(pair(3, { StatusCode: 0, ContentType: "" }));
  store.flush();
  assert.deepEqual(ids(get(store)), [idOf(3), idOf(2), idOf(1)]);
  assert.equal(countLabel(get(store)), "3 in the live view");
});

test("scrolled down in the live view, rows don't move and an N new count waits", async () => {
  const api = fakeApi({ traffic: pairs(50) });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 10);

  api.capture(pair(51));
  api.capture(pair(52));
  store.onRequest(pair(51));
  store.onRequest(pair(52));
  store.flush();
  assert.equal(ids(get(store))[0], idOf(50), "rows don't move");
  await store.countNewMatches();
  let state = get(store);
  assert.equal(state.results.newCount, 2);
  assert.deepEqual(countCalls(api).at(-1), { Query: "", After: idOf(50), Exclusion: { types: [], sources: [] } });

  // Back at the top, the new pairs load in.
  await scrollTo(store, 0);
  state = get(store);
  assert.deepEqual(ids(state).slice(0, 3), [idOf(52), idOf(51), idOf(50)]);
  assert.equal(state.results.newCount, 0);
});

test("query results count new matches after their as_of and show them in place", async () => {
  const total = PAGE_SIZE * 16;
  const even = (p) => Number(p.ID.slice(1)) % 2 === 0;
  const api = fakeApi({ traffic: pairs(total), queries: { even } });
  const store = createLedgerStore(api);
  await store.runQuery("even");
  assert.equal(newMatchesKind(get(store)), "pill");
  const asOf = get(store).results.asOf;

  // Scroll down until the top pages are dropped, then stop partway into
  // the window's second page.
  for (let step = 0; step < 7; step++) {
    await scrollTo(store, tableRows(get(store)).length - 40);
  }
  assert.equal(get(store).results.hasBefore, true);
  const before = ids(get(store));
  const topIndex = get(store).results.chunks[0].items.length + 30;
  await scrollTo(store, topIndex);
  const topRow = before[topIndex];

  for (let n = total + 1; n <= total + 4; n++) {
    api.capture(pair(n));
    store.onRequest(pair(n));
  }
  store.flush();
  await store.countNewMatches();
  assert.equal(get(store).results.newCount, 2);
  assert.deepEqual(countCalls(api).at(-1), { Query: "even", After: asOf, Exclusion: { types: [], sources: [] } });
  assert.equal(get(store).results.asOf, asOf, "the rows stay until Show");

  const reset = get(store).results.reset;
  await store.showNewMatches();
  let state = get(store);
  assert.equal(state.results.reset, reset, "a refresh in place doesn't send the table to the top");
  const after = ids(state);
  const at = after.indexOf(topRow);
  assert.ok(at >= 0 && at < 30, "the top visible row is read again, near the window's top");
  assert.deepEqual(after.slice(0, at + 1), before.slice(topIndex - at, topIndex + 1), "anchored at its page's cursor");
  assert.notEqual(state.results.asOf, asOf);
  assert.equal(state.results.newCount, 0);
  assert.equal(state.results.hasBefore, true);
  const refresh = pageCalls(api).at(-1);
  assert.equal(refresh.Direction, "forward");
  assert.ok(refresh.Cursor, "read from a cursor, not the top");
  assert.equal(refresh.AsOf, "", "the refresh reads under a new as_of");

  // Scrolling up loads the rows above, new matches included, newest first.
  for (let step = 0; step < 20 && get(store).results.hasBefore; step++) {
    await scrollTo(store, 0);
  }
  state = get(store);
  assert.equal(state.results.hasBefore, false);
  assert.deepEqual(ids(state).slice(0, 3), [idOf(total + 4), idOf(total + 2), idOf(total)]);
});

test("Show at the top of a sorted live view reads from the top", async () => {
  const api = fakeApi({ traffic: pairs(3, (n) => ({ Host: `h${n}.test` })) });
  const store = createLedgerStore(api);
  await store.populate();
  await store.sortBy("host");
  await scrollTo(store, 0);
  assert.equal(newMatchesKind(get(store)), "pill");
  api.capture(pair(4, { Host: "h0.test" }));
  store.onRequest(pair(4, { Host: "h0.test" }));
  store.flush();
  assert.equal(ids(get(store))[0], idOf(1), "other sorts never move rows");
  await store.countNewMatches();
  await store.showNewMatches();
  assert.equal(ids(get(store))[0], idOf(4));
  assert.equal(pageCalls(api).at(-1).Cursor, "");
});

test("an invalid query records the error and keeps the earlier results", async () => {
  const api = fakeApi({ traffic: pairs(3), queries: { one: (p) => p.ID === idOf(1) } });
  const store = createLedgerStore(api);
  await store.runQuery("one");
  await store.runQuery("bad");

  const state = get(store);
  assert.deepEqual(state.query.error, { query: "bad", message: "expected a value", position: 3 });
  assert.equal(state.query.ranQuery, "one");
  assert.deepEqual(ids(state), [idOf(1)]);
  assert.equal(countLabel(state), "1 matching");

  await store.runQuery("one");
  assert.equal(get(store).query.error, null);
});

test("querying is true while Marasi reads a query's first page, and clears with its result or error", async () => {
  const api = fakeApi({ traffic: pairs(3), queries: { one: (p) => p.ID === idOf(1) } });
  const store = createLedgerStore(api);
  await store.populate();
  assert.equal(get(store).querying, false);

  const running = store.runQuery("one");
  assert.equal(get(store).querying, true, "the read is in flight");
  await running;
  assert.equal(get(store).querying, false);

  const failing = store.runQuery("bad");
  assert.equal(get(store).querying, true);
  await failing;
  assert.equal(get(store).querying, false, "an invalid query clears it too");

  const sorting = store.sortBy("host");
  assert.equal(get(store).querying, true, "a sort reads from the top too");
  await sorting;
  assert.equal(get(store).querying, false);
});

test("clearing the query returns to the live view from the top", async () => {
  const api = fakeApi({ traffic: pairs(3), queries: { one: (p) => p.ID === idOf(1) } });
  const store = createLedgerStore(api);
  store.setQueryText("one");
  await store.runQuery();
  assert.ok(isQueryActive(get(store).query));
  await store.clearQuery();
  const state = get(store);
  assert.equal(state.queryText, "");
  assert.equal(isQueryActive(state.query), false);
  assert.deepEqual(ids(state), [idOf(3), idOf(2), idOf(1)]);
});

test("typing supersedes and aborts an in-flight mid-word query without flashing stale results or cancelling a live-view load", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({
    traffic: pairs(4),
    queries: {
      quo: (p) => p.Number <= 3,
      quok: (p) => p.Number === 1,
    },
  });
  const realQuery = api.queryTraffic;
  const pending = [];
  api.queryTraffic = (req, options) =>
    new Promise((resolve, reject) => {
      pending.push({ req, signal: options?.signal, resolve: () => resolve(realQuery(req, options)), reject });
    });

  const store = createLedgerStore(api);
  const populating = store.populate();
  assert.equal(pending.length, 1);

  // Typing before the debounce fires must not abort an in-flight initial live-view load.
  store.setQueryText("q");
  store.scheduleQuery("q");
  assert.equal(pending[0].signal?.aborted, false, "live-view load is left alone");
  pending.shift().resolve();
  await populating;
  store.setQueryText("");
  store.scheduleQuery("");
  await store.settled();
  assert.deepEqual(ids(get(store)), [idOf(4), idOf(3), idOf(2), idOf(1)]);

  // Pause long enough for "quo" to fire, then resume typing "quok" while "quo" is still in flight.
  store.setQueryText("quo");
  store.scheduleQuery("quo");
  assert.equal(get(store).queryPending, true);
  t.mock.timers.tick(QUERY_DELAY_MS - 1);
  assert.equal(pending.length, 0, "does not fire before QUERY_DELAY_MS");
  t.mock.timers.tick(1);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].req.Query, "quo");
  assert.equal(get(store).querying, true);

  const countCallsBefore = countCalls(api).length;
  store.setQueryText("quok");
  store.scheduleQuery("quok");
  assert.equal(pending[0].signal?.aborted, true, "superseded mid-word query is aborted immediately");
  assert.equal(get(store).querying, false);
  assert.equal(get(store).queryPending, true);

  // Even if the superseded response resolves instead of rejecting, it never flashes or counts.
  pending.shift().resolve();
  await Promise.resolve();
  assert.equal(get(store).query.ranQuery, "", "stale mid-word query never became ranQuery");
  assert.deepEqual(ids(get(store)), [idOf(4), idOf(3), idOf(2), idOf(1)], "stale rows never flashed");
  assert.equal(countCalls(api).length, countCallsBefore, "superseded query kicked off no count");

  t.mock.timers.tick(QUERY_DELAY_MS);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].req.Query, "quok");
  pending.shift().resolve();
  t.mock.timers.reset();
  await store.settled();

  assert.equal(get(store).query.ranQuery, "quok");
  assert.deepEqual(ids(get(store)), [idOf(1)]);
});

test("a pair keeps its number under any query or sort, gaps included", async () => {
  const traffic = [pair(1), pair(2), pair(4), pair(7)];
  const api = fakeApi({ traffic, queries: { even: (p) => p.Number % 2 === 0 } });
  const store = createLedgerStore(api);
  await store.runQuery("even");
  await store.sortBy("host");
  const rows = tableRows(get(store));
  assert.deepEqual(rows.map((row) => row.Number).sort(), [2, 4]);
  assert.equal(store.pairNumber(idOf(4)), 4);
  assert.equal(rows.find((row) => row.Number === 4)?.ID, idOf(4));
  assert.equal(rows.find((row) => row.Number === 3), undefined, "a deleted number finds nothing");
});

test("jumping to a request that isn't loaded reads the rows around it, under the same query and sort", async () => {
  const api = fakeApi({ traffic: pairs(1000) });
  const store = createLedgerStore(api);
  await store.populate();
  assert.equal(tableRows(get(store)).find((row) => row.Number === 300), undefined, "only the newest page is loaded");

  const { pair } = await store.goToNumber(300);
  assert.equal(pair.ID, idOf(300));
  const state = get(store);
  assert.equal(state.queryText, "", "the query is left alone");
  assert.equal(isQueryActive(state.query), false);
  const numbers = tableRows(state).map((row) => row.Number);
  assert.ok(numbers.includes(301) && numbers.includes(300) && numbers.includes(299), "rows on both sides");
  assert.deepEqual(numbers, [...numbers].sort((a, b) => b - a), "newest first");
  assert.equal(new Set(numbers).size, numbers.length, "no duplicate of 300");
  assert.equal(state.results.start, 1000 - numbers[0], "the readout knows where the window is");
  assert.equal(state.results.hasBefore, true);
  assert.equal(state.results.hasAfter, true);

  // Scrolling on keeps reading the same results by cursor.
  await scrollTo(store, tableRows(get(store)).length - 20);
  const more = tableRows(get(store)).map((row) => row.Number);
  assert.ok(more.at(-1) < numbers.at(-1), "older rows load below");
  assert.equal(pageCalls(api).at(-1).Query, "");
});

test("a jump under a query keeps the query's rows only", async () => {
  const api = fakeApi({ traffic: pairs(1000), queries: { even: (p) => p.Number % 2 === 0 } });
  const store = createLedgerStore(api);
  store.setQueryText("even");
  await store.runQuery();
  const { pair } = await store.goToNumber(400);
  assert.equal(pair.Number, 400);
  assert.ok(tableRows(get(store)).every((row) => row.Number % 2 === 0));
  assert.equal(get(store).queryText, "even");
});

test("a jump to a request the results don't hold opens it anyway, leaving them as they were", async () => {
  const api = fakeApi({ traffic: pairs(1000), queries: { even: (p) => p.Number % 2 === 0 } });
  const store = createLedgerStore(api);
  store.setQueryText("even");
  await store.runQuery();
  const before = tableRows(get(store));
  const { pair } = await store.goToNumber(301);
  assert.equal(pair.Number, 301);
  assert.equal(get(store).focusRow?.Number, 301, "it opens in the drawer");
  assert.equal(store.pairNumber(pair.ID), 301);
  assert.equal(tableRows(get(store)), before, "the table stays as it was");
});

test("a jump opens a request the Ledger hides, and only a number with no request is missing", async () => {
  const api = fakeApi({
    traffic: [...pairs(10, (n) => (n === 4 ? { ContentType: "image/png" } : {})), armory(11)],
    exclusion: ["image/*"],
    sources: ["armory"],
  });
  const store = createLedgerStore(api);
  await store.populate();
  const { pair } = await store.goToNumber(4);
  assert.equal(pair?.Number, 4);
  assert.equal(get(store).focusRow?.Number, 4);
  assert.equal((await store.goToNumber(11)).pair?.Number, 11, "an Armory request");
  assert.deepEqual(await store.goToNumber(4000), { reason: "missing" });
});

test("under another sort a jump opens a request that isn't loaded, without touching the table", async () => {
  const api = fakeApi({ traffic: pairs(1000) });
  const store = createLedgerStore(api);
  await store.populate();
  await store.sortBy("host");
  const rows = tableRows(get(store));
  assert.equal((await store.goToNumber(rows[5].Number)).pair.ID, rows[5].ID, "a loaded one opens in place");

  // Host ties sort by id, oldest first: 1 to 200 are loaded.
  assert.equal(rows.find((row) => row.Number === 201), undefined);
  const { pair } = await store.goToNumber(201);
  assert.equal(pair.Number, 201);
  const state = get(store);
  assert.equal(focusedPair(state)?.Number, 201, "the drawer shows it");
  assert.equal(store.pairNumber(pair.ID), 201, "titles name it");
  assert.deepEqual(selectedPairs(state).map((p) => p.Number), [201], "its actions act on it");
  assert.equal(tableRows(state), rows, "the table is as it was");
  assert.equal(state.queryText, "");
  assert.deepEqual(state.sort, { field: "host", desc: false });
});

test("next and previous go on from a request that isn't loaded, by #, back into the table", async () => {
  const api = fakeApi({ traffic: pairs(1000) });
  const store = createLedgerStore(api);
  await store.populate();
  await store.sortBy("host");
  await store.goToNumber(205);
  await store.stepSelection(-1);
  assert.equal(focusedPair(get(store))?.Number, 206, "previous is the next # up");
  await store.stepSelection(1);
  await store.stepSelection(1);
  assert.equal(focusedPair(get(store))?.Number, 204, "next is the next # down");
  for (let i = 0; i < 4; i++) await store.stepSelection(1);
  const state = get(store);
  assert.equal(focusedPair(state)?.Number, 200, "200 is loaded");
  assert.ok(tableRows(state).some((row) => row.ID === focusedPair(state).ID), "back among the loaded rows");
  await store.stepSelection(-1);
  assert.equal(focusedPair(get(store))?.Number, 199, "and steps by the table's order from there");
});

test("⌘] and ⌘[ step by # through the results, skipping what the query and the type filter leave out", async () => {
  const api = fakeApi({
    traffic: pairs(50, (n) => (n === 13 ? { ContentType: "image/png" } : {})),
    exclusion: ["image/png"],
    queries: { odd: (p) => p.Number % 2 === 1 },
  });
  const store = createLedgerStore(api);
  await store.populate();
  store.setQueryText("odd");
  await store.runQuery();
  const rows = tableRows(get(store));
  store.selectPair(idOf(11));
  assert.equal((await store.stepNumber(1)).pair.Number, 15, "12 and 14 fail the query, 13 the type filter");
  let state = get(store);
  assert.equal(focusedPair(state)?.Number, 15);
  assert.ok(tableRows(state).some((row) => row.ID === idOf(15)), "a loaded one is selected in the table");
  assert.equal(tableRows(state), rows, "the table is as it was");
  await store.stepNumber(-1);
  assert.equal(focusedPair(get(store))?.Number, 11, "previous skips the same pairs");
  store.selectPair(idOf(47));
  await store.stepNumber(1);
  assert.equal(focusedPair(get(store))?.Number, 49);
  assert.deepEqual(await store.stepNumber(1), { pair: null }, "nothing past the results' highest #");
  assert.equal(focusedPair(get(store))?.Number, 49, "the focus stays");
  store.selectPair(idOf(1));
  assert.deepEqual(await store.stepNumber(-1), { pair: null }, "nothing below the lowest");
});

test("⌘] from a request opened outside the results goes on to the next result", async () => {
  const api = fakeApi({ traffic: pairs(50), queries: { odd: (p) => p.Number % 2 === 1 } });
  const store = createLedgerStore(api);
  await store.populate();
  store.setQueryText("odd");
  await store.runQuery();
  await store.goToNumber(20);
  assert.equal(focusedPair(get(store))?.Number, 20, "20 opens on its own");
  await store.stepNumber(1);
  assert.equal(focusedPair(get(store))?.Number, 21);
  await store.goToNumber(20);
  await store.stepNumber(-1);
  assert.equal(focusedPair(get(store))?.Number, 19);
});

test("⌘⇧[ and ⌘⇧] open the results' first and last pairs, reading their page when it isn't loaded", async () => {
  const api = fakeApi({ traffic: pairs(1000) });
  const store = createLedgerStore(api);
  await store.populate();
  store.selectPair(idOf(990));
  assert.equal((await store.goToNumberEnd(false)).pair.Number, 1);
  let state = get(store);
  assert.equal(focusedPair(state)?.Number, 1, "the last pair of the newest-first results");
  assert.equal(tableRows(state).at(-1).Number, 1, "the table ends with it");
  assert.equal(state.results.hasAfter, false);
  assert.equal(state.results.start, 1000 - tableRows(state).length, "its rows' place in the results is known");
  await scrollTo(store, 0, 30);
  assert.ok(tableRows(get(store))[0].Number > tableRows(state)[0].Number, "pages above it load as the table scrolls up");
  assert.equal((await store.goToNumberEnd(true)).pair.Number, 1000);
  state = get(store);
  assert.equal(tableRows(state)[0].Number, 1000, "back at the top");
  assert.equal(state.results.start, 0);
  const reads = pageCalls(api).length;
  assert.equal((await store.goToNumberEnd(true)).pair.Number, 1000);
  assert.equal(pageCalls(api).length, reads, "an edge the window holds needs no read");
});

test("⌘⇧] opens the results' highest-numbered pair and ⌘⇧[ the lowest, under any sort", async () => {
  const api = fakeApi({ traffic: pairs(1000), queries: { even: (p) => p.Number % 2 === 0 } });
  const store = createLedgerStore(api);
  await store.populate();
  store.setQueryText("even");
  await store.runQuery();
  store.selectPair(idOf(990));
  assert.equal((await store.goToNumberEnd(false)).pair.Number, 2, "newest first: the bottom row, read when needed");
  assert.equal(tableRows(get(store)).at(-1).Number, 2);
  assert.equal((await store.goToNumberEnd(true)).pair.Number, 1000, "and the top row");
  assert.equal(tableRows(get(store))[0].Number, 1000);
  await store.sortBy("number");
  assert.equal((await store.goToNumberEnd(true)).pair.Number, 1000, "oldest first: the bottom row");
  assert.equal(tableRows(get(store)).at(-1).Number, 1000);
  await store.sortBy("host");
  const rows = tableRows(get(store));
  assert.equal((await store.goToNumberEnd(false)).pair.Number, 2, "another sort: read alone");
  assert.equal(focusedPair(get(store))?.Number, 2);
  assert.equal(tableRows(get(store)), rows, "the table stays as it is");
});

test("back to the live view clears the query and the sort and reads newest first from the top", async () => {
  const api = fakeApi({ traffic: pairs(3), queries: { one: (p) => p.ID !== idOf(2) } });
  const store = createLedgerStore(api);
  store.setQueryText("one");
  await store.runQuery();
  await store.sortBy("host");
  assert.equal(isLiveNewestFirst(get(store)), false);

  await store.backToLive();
  const state = get(store);
  assert.equal(state.queryText, "");
  assert.equal(isQueryActive(state.query), false);
  assert.deepEqual(state.sort, { field: "number", desc: true });
  assert.equal(isLiveNewestFirst(state), true);
  assert.deepEqual(ids(state), [idOf(3), idOf(2), idOf(1)]);
});

test("back to the live view from the live view itself reads nothing", async () => {
  const api = fakeApi({ traffic: pairs(2) });
  const store = createLedgerStore(api);
  await store.populate();
  const before = pageCalls(api).length;
  await store.backToLive();
  assert.equal(pageCalls(api).length, before);
});

test("the count shows 100,000+ when Marasi caps it, and the exclusion's hidden pairs", async () => {
  const api = fakeApi({
    traffic: [pair(1), pair(2, { ContentType: "image/png" }), pair(3)],
    exclusion: ["image/png"],
  });
  api.countTraffic = async (query, after, options = {}) =>
    options.IgnoreExclusion ? { Count: 3, Capped: false } : { Count: 2, Capped: false };
  const store = createLedgerStore(api);
  await store.populate();
  assert.equal(hiddenCount(get(store)), 1);

  api.countTraffic = async () => ({ Count: 100000, Capped: true });
  await store.reload();
  assert.equal(countLabel(get(store)), "100,000+ in the live view");
  assert.equal(hiddenCount(get(store)), null);
});

test("populate tells whether the project keeps its own exclusion", async () => {
  const following = createLedgerStore(fakeApi({ defaultExclusion: ["image/*"] }));
  await following.populate();
  assert.deepEqual(get(following).exclusion, ["image/*"]);
  assert.equal(get(following).ownExclusion, false);

  const own = createLedgerStore(fakeApi({ exclusion: [], defaultExclusion: ["image/*"] }));
  await own.populate();
  assert.deepEqual(get(own).exclusion, []);
  assert.equal(get(own).ownExclusion, true);
});

test("saving the exclusion normalises it and gives the project its own list", async () => {
  const api = fakeApi({ defaultExclusion: ["image/*"] });
  const store = createLedgerStore(api);
  await store.populate();
  await store.saveExclusion(["image/*", "Text/CSS; charset=utf-8"]);
  assert.deepEqual(get(store).exclusion, ["image/*", "text/css"]);
  assert.equal(get(store).ownExclusion, true);
  assert.deepEqual(api.calls.find((c) => c[0] === "setExclusion"), ["setExclusion", ["image/*", "text/css"]]);
});

test("resetting the exclusion follows the app default again and reruns the query", async () => {
  const api = fakeApi({
    traffic: [pair(1), pair(2, { ContentType: "image/png" }), pair(3, { ContentType: "text/css" })],
    exclusion: ["text/css"],
    defaultExclusion: ["image/*"],
    queries: { "host = x": () => true },
  });
  const store = createLedgerStore(api);
  await store.populate();
  await store.runQuery("host = x");
  api.calls.length = 0;

  await store.resetExclusion();

  assert.deepEqual(get(store).exclusion, ["image/*"]);
  assert.equal(get(store).ownExclusion, false);
  assert.deepEqual(api.calls[0], ["resetExclusion"]);
  assert.equal(pageCalls(api).at(-1).Query, "host = x");
  assert.deepEqual(ids(get(store)), [idOf(3), idOf(1)]);
});

test("a new pair whose response arrives under a hidden major type leaves the live view", async () => {
  const store = createLedgerStore(fakeApi({ traffic: [pair(1)], exclusion: ["image/*"] }));
  await store.populate();
  await store.settled();
  store.onRequest(pair(2, { StatusCode: 0, ContentType: "", Length: "" }));
  store.flush();
  assert.deepEqual(ids(get(store)), [idOf(2), idOf(1)]);
  store.onResponse({ ID: idOf(2), StatusCode: 200, ContentType: "Image/PNG; q=1", Length: "5" });
  store.flush();
  assert.deepEqual(ids(get(store)), [idOf(1)]);
});

test("hiding a type updates the table and the hidden count", async () => {
  const store = createLedgerStore(
    fakeApi({
      traffic: [pair(1, { ContentType: "text/css" }), pair(2, { ContentType: "text/html" })],
      exclusion: [],
    }),
  );
  await store.populate();
  await store.saveExclusion(["text/css"]);
  await store.settled();
  assert.deepEqual(ids(get(store)), [idOf(2)]);
  assert.equal(hiddenCount(get(store)), 1);
});

test("the Hidden menu's counts load on request", async () => {
  const counts = { Counts: [{ ContentType: "text/html", Count: 3 }], Sources: { armory: 5, launchpad: 0 }, Complete: { sitemap: false } };
  const api = fakeApi({ typeCounts: counts });
  const store = createLedgerStore(api);
  assert.deepEqual(get(store).typeCounts, { counts: [], sources: {}, complete: true, loaded: false });

  await store.loadTypeCounts();

  assert.deepEqual(get(store).typeCounts, {
    counts: [{ ContentType: "text/html", Count: 3 }],
    sources: { armory: 5, launchpad: 0 },
    complete: false,
    loaded: true,
  });
});

test("counts that arrive after a project switch are dropped", async () => {
  let resolve;
  const api = fakeApi({ typeCounts: () => new Promise((r) => (resolve = r)) });
  const store = createLedgerStore(api);
  const loading = store.loadTypeCounts();
  store.clear();
  resolve({ Counts: [{ ContentType: "text/html", Count: 3 }], Complete: {} });
  await loading;
  assert.equal(get(store).typeCounts.loaded, false);
});

test("editing the app default updates a project that follows it", async () => {
  const api = fakeApi({
    traffic: [pair(1), pair(2, { ContentType: "font/woff2" })],
    defaultExclusion: ["image/*"],
    queries: { "host = x": () => true },
  });
  const store = createLedgerStore(api);
  await store.populate();
  await store.runQuery("host = x");
  assert.deepEqual(ids(get(store)), [idOf(2), idOf(1)]);
  api.calls.length = 0;

  await store.saveDefaultExclusion(["image/*", "Font/*"]);

  assert.deepEqual(get(store).defaultExclusion, ["image/*", "font/*"]);
  assert.deepEqual(get(store).exclusion, ["image/*", "font/*"]);
  assert.deepEqual(api.calls[0], ["setDefaultExclusion", ["image/*", "font/*"]]);
  assert.equal(pageCalls(api).at(-1).Query, "host = x");
  assert.deepEqual(ids(get(store)), [idOf(1)]);
});

test("editing the app default leaves a project's own list alone", async () => {
  const api = fakeApi({ exclusion: ["text/css"], defaultExclusion: ["image/*"] });
  const store = createLedgerStore(api);
  await store.populate();
  api.calls.length = 0;

  await store.saveDefaultExclusion(["font/*"]);

  assert.deepEqual(get(store).exclusion, ["text/css"]);
  assert.deepEqual(api.calls, [["setDefaultExclusion", ["font/*"]]]);
});

test("loadDefaultExclusion reads the app default", async () => {
  const store = createLedgerStore(fakeApi({ defaultExclusion: ["image/*"] }));
  assert.deepEqual(await store.loadDefaultExclusion(), ["image/*"]);
  assert.deepEqual(get(store).defaultExclusion, ["image/*"]);
  store.clear();
  assert.deepEqual(get(store).defaultExclusion, ["image/*"], "a project switch keeps the app default");
});

test("selected pairs stay selected when their page is dropped, and a fresh read drops them", async () => {
  const api = fakeApi({ traffic: pairs(PAGE_SIZE * 10), queries: { odd: (p) => Number(p.ID.slice(1)) % 2 === 1 } });
  const store = createLedgerStore(api);
  await store.populate();
  const [a, b] = [tableRows(get(store))[3].ID, tableRows(get(store))[5].ID];
  store.clickRow(a);
  store.clickRow(b, { toggle: true });
  for (let step = 0; step < 9; step++) {
    await scrollTo(store, tableRows(get(store)).length - 40);
  }
  assert.ok(!ids(get(store)).includes(a), "their page was dropped");
  assert.deepEqual([...get(store).selection.ids].sort(), [a, b].sort());
  assert.equal(focusedPair(get(store))?.ID, b);

  await store.runQuery("odd");
  const kept = [a, b].filter((id) => Number(id.slice(1)) % 2 === 1);
  assert.deepEqual([...get(store).selection.ids], kept);
});

test("clearing for another project drops a page still loading", async () => {
  let release;
  const api = fakeApi();
  api.queryTraffic = () => new Promise((resolve) => (release = resolve));
  const store = createLedgerStore(api);
  const loading = store.populate();
  store.clear();
  release({ Items: [pair(1)], NextCursor: null, PrevCursor: null, AsOf: idOf(1), IndexComplete: true });
  await loading;
  assert.deepEqual(ids(get(store)), []);
});

test("toggling a query term adds it to the query box and runs the query", async () => {
  const api = fakeApi({
    traffic: pairs(2),
    queries: { "host = x note:*": (p) => p.ID === idOf(1) },
  });
  const store = createLedgerStore(api);
  store.setQueryText("host = x");
  await store.toggleQueryTerm("note:*");
  const state = get(store);
  assert.equal(state.queryText, "host = x note:*");
  assert.equal(state.query.ranQuery, "host = x note:*");
  assert.deepEqual(ids(state), [idOf(1)]);
});

test("toggling the query's only term off returns to the live view", async () => {
  const store = createLedgerStore(fakeApi({ traffic: pairs(2), queries: { "finding:*": () => false } }));
  await store.populate();
  await store.toggleQueryTerm("finding:*");
  await store.toggleQueryTerm("finding:*");
  const state = get(store);
  assert.equal(state.queryText, "");
  assert.ok(!isQueryActive(state.query));
});

test("counting a query reads its count, capped, and a failed one is null", async () => {
  const api = fakeApi({
    counts: {
      "note:*": { Count: 3, Capped: false, IndexComplete: true },
      "finding:*": { Count: 100000, Capped: true, IndexComplete: true },
      "test_case:*": { Count: 0, Capped: false, IndexComplete: true, QueryError: { Message: "bad", Position: 1 } },
      "launchpad:*": new Error("no project"),
    },
  });
  const store = createLedgerStore(api);
  const queries = ["note:*", "finding:*", "test_case:*", "launchpad:*"];
  const counts = Object.fromEntries(await Promise.all(queries.map(async (q) => [q, await store.countQuery(q)])));
  assert.deepEqual(counts, {
    "note:*": { count: 3, capped: false },
    "finding:*": { count: 100000, capped: true },
    "test_case:*": null,
    "launchpad:*": null,
  });
  assert.ok(countCalls(api).some((req) => req.Query === "note:*" && req.After === ""));
});

test("live pairs at the top leave the results' as_of alone, so later pages agree", async () => {
  const api = fakeApi({ traffic: pairs(PAGE_SIZE * 2) });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 0);
  const asOf = get(store).results.asOf;

  const arrived = PAGE_SIZE * 2 + 1;
  api.capture(pair(arrived));
  store.onRequest(pair(arrived));
  store.flush();
  assert.equal(ids(get(store))[0], idOf(arrived));
  assert.equal(get(store).results.asOf, asOf, "every page of these results passes the same as_of");

  await scrollTo(store, PAGE_SIZE - 20);
  const forward = pageCalls(api).filter((req) => req.Cursor);
  assert.ok(forward.length > 0);
  assert.ok(forward.every((req) => req.AsOf === asOf));
  const state = get(store);
  assert.equal(tableRows(state).length, PAGE_SIZE * 2 + 1);
  assert.equal(new Set(ids(state)).size, tableRows(state).length, "no row twice");

  // Scrolled down, only pairs after the shown one are new matches.
  api.capture(pair(arrived + 1));
  store.onRequest(pair(arrived + 1));
  store.flush();
  await store.countNewMatches();
  assert.equal(get(store).results.newCount, 1);
  assert.deepEqual(countCalls(api).at(-1), { Query: "", After: idOf(arrived), Exclusion: { types: [], sources: [] } });
});

test("⌘A after live pairs joined the top covers them", async () => {
  const api = fakeApi({ traffic: pairs(3) });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 0);
  api.capture(pair(4));
  store.onRequest(pair(4));
  store.flush();
  store.selectAll();
  assert.equal(get(store).selection.query.asOf, idOf(4));
  assert.ok(get(store).selection.ids.has(idOf(4)));
});

test("the live view stays within the window as pairs pour in at the top", async () => {
  const api = fakeApi({ traffic: pairs(PAGE_SIZE) });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 0);
  const focus = idOf(PAGE_SIZE);
  store.selectPair(focus);

  let n = PAGE_SIZE;
  for (let burst = 0; burst < 10; burst++) {
    for (let k = 0; k < PAGE_SIZE; k++) {
      n += 1;
      api.capture(pair(n));
      store.onRequest(pair(n));
    }
    store.flush();
    await store.settled();
  }
  store.flush();
  await store.settled();

  let state = get(store);
  assert.ok(tableRows(state).length <= MAX_WINDOW_ROWS, "the window stays bounded");
  assert.equal(ids(state)[0], idOf(n), "the newest pair is at the top");
  assert.equal(state.results.hasAfter, true);
  assert.equal(focusedPair(state)?.ID, focus, "the drawer keeps its pair");

  // The dropped rows page back in by cursor.
  for (let step = 0; step < 30 && get(store).results.hasAfter; step++) {
    await scrollTo(store, tableRows(get(store)).length - 40);
  }
  state = get(store);
  assert.equal(state.results.hasAfter, false);
  assert.equal(ids(state).at(-1), idOf(1));
});

test("new-match counts wait for traffic to pause, but no longer than the max wait", async (t) => {
  const api = fakeApi({ traffic: pairs(50) });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 10);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const counted = () => countCalls(api).filter((req) => req.After).length;

  let n = 50;
  const arrive = () => {
    n += 1;
    api.capture(pair(n));
    store.onRequest(pair(n));
    store.flush();
  };
  // Each new pair restarts the wait.
  arrive();
  t.mock.timers.tick(NEW_MATCHES_DELAY_MS - 100);
  arrive();
  t.mock.timers.tick(NEW_MATCHES_DELAY_MS - 100);
  await store.settled();
  assert.equal(counted(), 0, "still waiting for traffic to pause");
  t.mock.timers.tick(100);
  await store.settled();
  assert.equal(counted(), 1);

  // Steady traffic is still counted once the max wait runs out.
  for (let elapsed = 0; elapsed < NEW_MATCHES_MAX_WAIT_MS; elapsed += NEW_MATCHES_DELAY_MS / 2) {
    arrive();
    t.mock.timers.tick(NEW_MATCHES_DELAY_MS / 2);
  }
  await store.settled();
  assert.equal(counted(), 2);
});

test("the store says once the project's exclusion has loaded", async () => {
  const api = fakeApi({ traffic: pairs(1), exclusion: ["image/*"] });
  let release;
  const read = api.getExclusion;
  api.getExclusion = () => new Promise((resolve) => (release = () => resolve(read())));
  const store = createLedgerStore(api);
  const loading = store.populate();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(get(store).exclusionLoaded, false);
  release();
  await loading;
  assert.equal(get(store).exclusionLoaded, true);
  assert.deepEqual(get(store).exclusion, ["image/*"]);
  store.clear();
  assert.equal(get(store).exclusionLoaded, false);
});

test("a failed initial exclusion read blocks saveExclusion until reloaded so stored types aren't overwritten", async () => {
  const api = fakeApi({ traffic: pairs(1), exclusion: ["image/*", "text/css"] });
  let failRead = true;
  const origGet = api.getExclusion;
  let saved = null;
  const origSet = api.setExclusion;
  api.getExclusion = async () => {
    if (failRead) throw new Error("service timeout");
    return origGet();
  };
  api.setExclusion = async (types) => {
    saved = types;
    return origSet(types);
  };
  const store = createLedgerStore(api);
  await store.populate();
  assert.equal(get(store).exclusionLoaded, true);
  assert.equal(get(store).exclusionFailed, true);

  await assert.rejects(() => store.saveExclusion(["video/*"]), /Couldn't read hidden content types/);
  assert.equal(saved, null, "must not overwrite stored exclusion while initial read failed");

  failRead = false;
  assert.equal(await store.reloadExclusion(), true);
  assert.equal(get(store).exclusionFailed, false);
  assert.deepEqual(get(store).exclusion, ["image/*", "text/css"]);

  await store.saveExclusion([...get(store).exclusion, "video/*"]);
  assert.deepEqual(saved, ["image/*", "text/css", "video/*"]);
});

test("query results count the pairs the exclusion hides too", async () => {
  const api = fakeApi({
    traffic: [pair(1), pair(2, { ContentType: "image/png" }), pair(3), pair(4, { ContentType: "image/png" })],
    exclusion: ["image/png"],
    queries: { early: (p) => p.ID <= idOf(2) },
  });
  const store = createLedgerStore(api);
  await store.populate();
  await store.runQuery("early");
  assert.equal(hiddenCount(get(store)), 1);
  const asOf = get(store).results.asOf;
  assert.ok(countCalls(api).some((req) => req.Query === "early" && req.IgnoreExclusion && req.AsOf === asOf));
});

test("saving a note writes it through the api and marks whether the pair has one", async () => {
  const api = fakeApi({ traffic: pairs(2) });
  const saved = [];
  api.updateNote = async (id, text) => saved.push([id, text]);
  const store = createLedgerStore(api);
  await store.populate();

  await store.saveNote(idOf(1), "token leaks here");
  assert.deepEqual(saved, [[idOf(1), "token leaks here"]]);
  assert.equal(tableRows(get(store)).find((row) => row.ID === idOf(1)).Metadata.has_note, 1);

  await store.saveNote(idOf(1), "");
  assert.equal(tableRows(get(store)).find((row) => row.ID === idOf(1)).Metadata.has_note, 0, "an empty note is no note");
});

test("a failed note save leaves the pair's note mark as it was and rejects", async () => {
  const api = fakeApi({ traffic: pairs(1) });
  api.updateNote = async () => {
    throw new Error("disk full");
  };
  const store = createLedgerStore(api);
  await store.populate();
  await assert.rejects(store.saveNote(idOf(1), "x"), /disk full/);
  assert.equal(tableRows(get(store)).find((row) => row.ID === idOf(1)).Metadata?.has_note, undefined);
});

test("resync brings the rows up to date in place, keeping the view, selection and drawer", async () => {
  const api = fakeApi({ traffic: pairs(50) });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 10);
  store.clickRow(idOf(30));
  store.clickRow(idOf(31), { toggle: true });
  const before = get(store);

  // Missed while the stream was down: a pair deleted, one highlighted, one
  // captured.
  api.db.splice(api.db.findIndex((p) => p.ID === idOf(45)), 1);
  api.db.find((p) => p.ID === idOf(31)).Highlight = 4;
  api.capture(pair(51));

  await store.resync();
  const state = get(store);
  assert.equal(state.results.reset, before.results.reset, "the table keeps its scroll");
  assert.ok(!ids(state).includes(idOf(45)), "the deleted pair goes");
  assert.ok(!ids(state).includes(idOf(51)), "rows don't move: the new pair waits");
  assert.equal(state.results.newCount, 1);
  assert.equal(tableRows(state).find((row) => row.ID === idOf(31)).Highlight, 4);
  assert.deepEqual([...state.selection.ids], [idOf(30), idOf(31)]);
  assert.equal(state.selection.focus, idOf(31));
  assert.equal(focusedPair(state).Highlight, 4, "the drawer shows the pair as it is now");
  assert.equal(countLabel(state), "49 in the live view");
});

test("resync reads the project's exclusion again, and reloads when another client changed it", async () => {
  const api = fakeApi({ traffic: pairs(5, (n) => ({ ContentType: n === 5 ? "text/css" : "application/json" })) });
  const store = createLedgerStore(api);
  await store.populate();
  assert.equal(tableRows(get(store)).length, 5);

  // Another client gave the project its own list.
  await api.setExclusion(["text/css"]);
  await store.resync();
  const state = get(store);
  assert.deepEqual(state.exclusion, ["text/css"]);
  assert.equal(state.ownExclusion, true);
  assert.ok(!ids(state).includes(idOf(5)));
});

// Changes another client makes reach the Ledger as events (ledgerStore.js
// routes them here) and show without a resync.

test("a bulk change elsewhere rereads the rows once, in place, after the burst settles", async (t) => {
  const api = fakeApi({ traffic: pairs(50) });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 10);
  store.clickRow(idOf(30));
  const before = get(store);
  const reads = pageCalls(api).length;

  t.mock.timers.enable({ apis: ["setTimeout"] });
  api.db.find((p) => p.ID === idOf(30)).Highlight = 2;
  api.db.splice(api.db.findIndex((p) => p.ID === idOf(40)), 1);
  for (const change of ["highlight", "delete", "note"]) {
    store.onTrafficChanged({ change, count: 1, selection: { ids: [idOf(30)] } });
    t.mock.timers.tick(EVENT_SETTLE_MS - 1);
  }
  assert.equal(pageCalls(api).length, reads, "nothing reads while changes keep coming");
  t.mock.timers.tick(1);
  t.mock.timers.reset();
  await store.settled();

  const state = get(store);
  assert.equal(pageCalls(api).length, reads + 1, "one read for the burst");
  assert.equal(state.results.reset, before.results.reset, "the table keeps its scroll");
  assert.equal(focusedPair(state).Highlight, 2, "the row and drawer show the highlight");
  assert.ok(!ids(state).includes(idOf(40)), "the deleted pair goes");
  assert.equal(state.selection.focus, idOf(30));
});

test("metadata.updated replaces the pair's metadata in its row and the drawer", async () => {
  const api = fakeApi({ traffic: pairs(3, () => ({ Metadata: { tag: "old", has_note: 0 } })) });
  const store = createLedgerStore(api);
  await store.populate();
  store.clickRow(idOf(2));

  store.onMetadataUpdated({ id: idOf(2), metadata: { tag: "new", has_note: 0 } });
  const state = get(store);
  assert.deepEqual(focusedPair(state).Metadata, { tag: "new", has_note: 0 });
  assert.deepEqual(tableRows(state).find((row) => row.ID === idOf(1)).Metadata, { tag: "old", has_note: 0 });
});

test("streamed_pair events replace a row's streamed state, in the table and the drawer", async () => {
  const api = fakeApi({ traffic: pairs(3, () => ({ Streamed: null })) });
  const store = createLedgerStore(api);
  await store.populate();
  store.clickRow(idOf(2));
  const row = (id) => tableRows(get(store)).find((r) => r.ID === id);

  const started = { request: { framing: "grpc", ending: null }, response: null };
  store.onStreamedPair({ ID: idOf(2), Streamed: started });
  assert.deepEqual(row(idOf(2)).Streamed, started);
  assert.deepEqual(focusedPair(get(store)).Streamed, started);

  const ended = { request: { framing: "grpc", ending: "complete" }, response: { framing: "grpc", ending: "reset" } };
  store.onStreamedPair({ ID: idOf(2), Streamed: ended });
  assert.deepEqual(row(idOf(2)).Streamed, ended);
  assert.equal(row(idOf(1)).Streamed, null, "other rows stay");
});

test("a streamed pair's traffic.response replaces its streamed state; an ordinary response leaves it", async () => {
  const live = { request: { framing: "sse", ending: null }, response: null };
  const api = fakeApi({ traffic: pairs(2, (n) => ({ Streamed: n === 1 ? live : null })) });
  const store = createLedgerStore(api);
  await store.populate();
  const row = (id) => tableRows(get(store)).find((r) => r.ID === id);

  const ended = { request: { framing: "sse", ending: "cancelled" }, response: null };
  store.onResponse({ ID: idOf(1), StatusCode: 200, Streamed: ended });
  store.onResponse({ ID: idOf(2), StatusCode: 204 });
  store.flush();
  assert.deepEqual(row(idOf(1)).Streamed, ended);
  assert.equal(row(idOf(2)).Streamed, null);
});

test("streamed_pair.started right after traffic.request marks the new row when it joins", async () => {
  const api = fakeApi({ traffic: pairs(2) });
  const store = createLedgerStore(api);
  await store.populate();

  const started = { request: { framing: "grpc", ending: null }, response: null };
  store.onRequest(pair(3, { StatusCode: 0 }));
  store.onStreamedPair({ ID: idOf(3), Streamed: started });
  store.flush();
  assert.deepEqual(tableRows(get(store)).find((r) => r.ID === idOf(3)).Streamed, started);
});

test("note events mark whether the pair has a note, as a new row the drawer reads again", async () => {
  const api = fakeApi({ traffic: pairs(2, () => ({ Metadata: {} })) });
  const store = createLedgerStore(api);
  await store.populate();
  store.clickRow(idOf(1));
  const row = focusedPair(get(store));

  store.onNoteUpdated({ id: idOf(1), note: "seen in prod" });
  const noted = focusedPair(get(store));
  assert.equal(noted.Metadata.has_note, 1);
  assert.notEqual(noted, row, "a new row, so the drawer reads the note again");

  store.onNoteUpdated({ id: idOf(1), note: "edited elsewhere" });
  assert.notEqual(focusedPair(get(store)), noted, "a new text is a new row too");

  store.onNoteDeleted({ id: idOf(1) });
  assert.equal(focusedPair(get(store)).Metadata.has_note, 0);
});

test("traffic.index_complete rereads results the index left incomplete, and only those", async () => {
  const api = fakeApi({ traffic: pairs(5), queries: { odd: (p) => p.Number % 2 === 1 } });
  const incomplete = api.queryTraffic;
  let complete = false;
  api.queryTraffic = async (req) => ({ ...(await incomplete(req)), IndexComplete: complete });
  const store = createLedgerStore(api);
  await store.populate();
  await store.runQuery("odd");
  assert.equal(indexWarning(get(store)), "Search index still building");

  complete = true;
  const reads = pageCalls(api).length;
  store.onIndexComplete();
  await store.settled();
  assert.equal(indexWarning(get(store)), "");
  assert.equal(pageCalls(api).length, reads + 1);

  store.onIndexComplete();
  await store.settled();
  assert.equal(pageCalls(api).length, reads + 1, "complete results aren't read again");
});

test("a query's count asks Marasi for each lane's count over the whole results", async () => {
  const lanes = LANE_GROUPS.map((_, i) => ({ Count: 10 + i, Capped: i === 1 }));
  const api = fakeApi({
    traffic: pairs(40),
    queries: { even: (p) => Number(p.ID.slice(1)) % 2 === 0 },
    counts: { even: { Count: 20, Capped: false, IndexComplete: false, MatchedIn: lanes } },
  });
  const store = createLedgerStore(api);
  await store.runQuery("");
  assert.deepEqual(countCalls(api).at(-1).MatchedIn, [], "the live view asks for no lanes");
  await store.runQuery("even");
  const asked = countCalls(api).filter((c) => c.Query === "even" && !c.IgnoreExclusion);
  assert.deepEqual(asked.at(-1).MatchedIn, LANE_GROUPS);
  const { count } = get(store).results;
  assert.deepEqual(count.matchedIn, lanes);
  assert.equal(count.indexComplete, false);
});

test("when a count hits the cap with an active exclusion, the redundant unfiltered scan is skipped", async () => {
  const api = fakeApi({
    traffic: [pair(1), pair(2, { ContentType: "image/png" })],
    exclusion: ["image/png"],
    counts: { "": { Count: 100000, Capped: true, IndexComplete: true } },
  });
  const store = createLedgerStore(api);
  await store.populate();
  const ignoreExclusionCalls = countCalls(api).filter((c) => c.IgnoreExclusion);
  assert.equal(ignoreExclusionCalls.length, 0, "capped live count skips the second IgnoreExclusion scan");
  assert.equal(hiddenCount(get(store)), null);
});

test("failed saveExclusion, saveDefaultExclusion and saveDefaultSources roll back optimistic state", async () => {
  const api = fakeApi({ traffic: pairs(2), defaultExclusion: ["image/*"], sources: ["armory"] });
  api.setExclusion = async () => {
    throw new Error("service refused");
  };
  api.setDefaultExclusion = async () => {
    throw new Error("disk full");
  };
  const store = createLedgerStore(api);
  await store.populate();
  await store.loadDefaultExclusion();

  await assert.rejects(store.saveExclusion(["image/*", "text/css"]), /service refused/);
  assert.deepEqual(get(store).exclusion, ["image/*"]);
  assert.equal(get(store).ownExclusion, false);

  await assert.rejects(store.saveDefaultExclusion(["font/*"]), /disk full/);
  assert.deepEqual(get(store).defaultExclusion, ["image/*"]);
  assert.deepEqual(get(store).exclusion, ["image/*"]);

  api.setDefaultSources = api.setDefaultExclusion;
  await store.loadDefaultSources();
  await assert.rejects(store.saveDefaultSources([]), /disk full/);
  assert.deepEqual([get(store).defaultSources, get(store).sourceExclusion], [["armory"], ["armory"]]);
});

test("goToNumber reports reason failed rather than missing when the traffic read rejects", async () => {
  const api = fakeApi({ traffic: pairs(2) });
  const store = createLedgerStore(api);
  await store.populate();
  api.queryTraffic = async () => {
    throw new Error("connection lost");
  };
  api.countTraffic = async () => {
    throw new Error("connection lost");
  };
  const res = await store.goToNumber(512);
  assert.equal(res.pair, undefined);
  assert.equal(res.reason, "failed");
});

test("live pairs that joined the top return when their page is trimmed and scrolled back up", async () => {
  const total = PAGE_SIZE * 10;
  const traffic = pairs(total);
  const api = fakeApi({ traffic });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 0);

  // Add 10 live pairs at the top; they also live in the service's traffic list.
  for (let n = total + 1; n <= total + 10; n++) {
    const p = pair(n);
    api.capture(p);
    store.onRequest(p);
  }
  store.flush();
  assert.equal(tableRows(get(store))[0].Number, total + 10);

  // Scroll down until trim drops the top chunk holding the live pairs.
  for (let step = 0; step < 9; step++) {
    await scrollTo(store, tableRows(get(store)).length - 40);
  }
  assert.equal(get(store).results.hasBefore, true);

  // Scroll all the way back up to the top: the live pairs must come back.
  while (get(store).results.hasBefore) {
    await scrollTo(store, 0);
  }
  assert.equal(tableRows(get(store))[0].Number, total + 10);
  assert.equal(get(store).results.start, 0);
});

// Hidden sources: unlike a content type, a pair's source is known as its
// request arrives, so a hidden one never reaches the table.
const hiding = { sources: ["armory"] };
const sendRun = (store, api, from, to) => {
  for (let n = from; n <= to; n++) {
    api.capture(armory(n));
    store.onRequest(armory(n, { StatusCode: 0, ContentType: "" }));
    store.onResponse({ ID: idOf(n), StatusCode: 200, ContentType: "text/html", Metadata: { armory_run_id: "r1" } });
  }
};

// Pairs whose response shows a hidden content type.
const sendImages = (store, api, from, to) => {
  for (let n = from; n <= to; n++) {
    api.capture(pair(n, { ContentType: "image/png" }));
    store.onRequest(pair(n, { StatusCode: 0, ContentType: "" }));
    store.onResponse({ ID: idOf(n), StatusCode: 200, ContentType: "image/png", Metadata: {} });
  }
};
// Lets traffic pause until the hidden pairs are counted, however recently
// they last were.
async function pause(t, store) {
  store.flush();
  t.mock.timers.tick(NEW_MATCHES_MAX_WAIT_MS);
  await store.settled();
}

test("a hidden run's requests stay out of the live view, which still takes other traffic", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: [pair(1), armory(2), launched(3)], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  assert.deepEqual(ids(get(store)), [idOf(3), idOf(1)]);
  assert.equal(countLabel(get(store)), "2 in the live view");
  assert.equal(hiddenCount(get(store)), 1);

  const { chunks } = get(store).results;
  const calls = api.calls.length;
  sendRun(store, api, 4, 40);
  await pause(t, store);
  assert.equal(get(store).results.chunks, chunks, "the table doesn't move");
  assert.equal(hiddenCount(get(store)), 38);
  assert.equal(api.calls.length - calls, 2, "the run is counted once, not per request");

  api.capture(pair(41));
  store.onRequest(pair(41));
  store.flush();
  assert.deepEqual(ids(get(store)), [idOf(41), idOf(3), idOf(1)]);
  await store.refresh();
  assert.equal(countLabel(get(store)), "3 in the live view");
  assert.equal(hiddenCount(get(store)), 38, "Marasi's count agrees");
});

test("requests that arrive while the results are counted are added to the count", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: [pair(1), armory(2)], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  const count = api.countTraffic;
  let release;
  const held = new Promise((resolve) => (release = resolve));
  api.countTraffic = async (...args) => {
    const counted = await count(...args);
    await held;
    return counted;
  };
  const reading = store.reload();
  while (get(store).querying) await new Promise((resolve) => setImmediate(resolve));
  sendRun(store, api, 3, 5);
  api.capture(pair(6));
  store.onRequest(pair(6));
  store.flush();
  release();
  await reading;
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 4);
  assert.equal(countLabel(get(store)), "2 in the live view");
});

test("away from the top, hidden requests raise the hidden count, by source and by type", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: pairs(50), exclusion: ["image/*"], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 10);
  sendRun(store, api, 51, 55);
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 5);
  assert.equal(get(store).results.newCount, 0);
  sendImages(store, api, 56, 58);
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 8);
  await store.refresh();
  assert.equal(hiddenCount(get(store)), 8, "rows read again in place keep it");
});

test("during a query, a burst of hidden matches is counted once it pauses, by source and by type", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: [pair(1), armory(2)], exclusion: ["image/*"], queries: { even: (p) => p.Number % 2 === 0 }, ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  await store.runQuery("even");
  assert.equal(hiddenCount(get(store)), 1);
  const before = countCalls(api).length;
  sendRun(store, api, 3, 22);
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 11);
  assert.equal(get(store).results.newCount, 0);
  assert.equal(countCalls(api).length - before, 2);
  sendImages(store, api, 23, 26);
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 13);
});

test("requests that arrive while the hidden ones are counted neither get lost nor count as hidden by mistake", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: [pair(1), armory(2)], queries: { all: () => true }, ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  await store.runQuery("all");
  sendRun(store, api, 3, 4);
  const count = api.countTraffic;
  api.countTraffic = async (query, after, options) => {
    if (!options?.IgnoreExclusion) return count(query, after, options);
    api.countTraffic = count;
    // Between the two counts: a visible match. After both: a hidden one.
    api.capture(pair(5));
    store.onRequest(pair(5));
    const all = await count(query, after, options);
    sendRun(store, api, 6, 6);
    store.flush();
    return all;
  };
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 3, "the visible match isn't one");
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 4);
});

test("hidden requests still waiting to reach the table are counted once by a resync, a re-sort and the menu", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = (api) => api.db.filter((p) => sourceOf(p.Metadata) === "armory").length;
  const api = fakeApi({ traffic: pairs(3), typeCounts: () => ({ Counts: [], Sources: { armory: sent(api) } }), ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  sendRun(store, api, 4, 6);
  await store.resync();
  assert.equal(hiddenCount(get(store)), 3);
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 3);

  sendRun(store, api, 7, 8);
  await store.sortBy("host");
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 5);

  sendRun(store, api, 9, 10);
  await store.loadTypeCounts();
  await pause(t, store);
  assert.equal(get(store).typeCounts.sources.armory, 7);
});

test("a hidden count past Marasi's cap stays unknown while more hidden requests arrive", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: pairs(50), ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  await scrollTo(store, 10);
  const count = api.countTraffic;
  api.countTraffic = async (query, after, options) =>
    options?.IgnoreExclusion ? { Count: 100000, Capped: true } : count(query, after, options);
  await store.resync();
  assert.equal(hiddenCount(get(store)), null);
  sendRun(store, api, 51, 55);
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), null);
});

test("a response that hides its pair moves it from the results count to the hidden count", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: [pair(1)], exclusion: ["image/*"] });
  const store = createLedgerStore(api);
  await store.populate();
  store.onRequest(pair(2, { StatusCode: 0, ContentType: "" }));
  store.flush();
  assert.equal(countLabel(get(store)), "2 in the live view");
  api.capture(pair(2, { ContentType: "image/png" }));
  store.onResponse({ ID: idOf(2), StatusCode: 200, ContentType: "image/png" });
  await pause(t, store);
  assert.equal(countLabel(get(store)), "1 in the live view");
  assert.equal(hiddenCount(get(store)), 1);
});

test("a slow results count never puts back an older hidden count", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: [pair(1), armory(2)], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  const count = api.countTraffic;
  let release;
  const held = new Promise((resolve) => (release = resolve));
  // Only the results' own count, which asks for the lanes, is slow.
  api.countTraffic = async (query, after, options) => {
    const counted = await count(query, after, options);
    if (options.MatchedIn) await held;
    return counted;
  };
  const reading = store.reload();
  while (get(store).querying) await turn();
  sendRun(store, api, 3, 5);
  store.flush();
  t.mock.timers.tick(NEW_MATCHES_DELAY_MS);
  while (hiddenCount(get(store)) !== 4) await turn();
  release();
  await reading;
  assert.equal(hiddenCount(get(store)), 4);
});

test("a hidden request's response has the hidden matches counted again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: [pair(1)], queries: { failing: (p) => p.StatusCode === 500 }, ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  await store.runQuery("failing");
  api.capture(armory(2, { StatusCode: 0 }));
  store.onRequest(armory(2, { StatusCode: 0 }));
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 0);
  api.db.find((p) => p.ID === idOf(2)).StatusCode = 500;
  store.onResponse({ ID: idOf(2), StatusCode: 500, ContentType: "text/html", Metadata: { armory_run_id: "r1" } });
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 1);
});

test("a slow hidden run is counted every few seconds, and once more after it stops", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: [pair(1)], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  await store.loadTypeCounts();
  api.calls.length = 0;
  const seconds = 12;
  for (let n = 2; n < 2 + seconds; n++) {
    sendRun(store, api, n, n);
    store.flush();
    for (let ms = 0; ms < 1000; ms += 100) {
      t.mock.timers.tick(100);
      await store.settled();
    }
  }
  const most = 1 + (seconds * 1000) / NEW_MATCHES_MAX_WAIT_MS;
  const rounds = () => [countCalls(api).filter((req) => req.IgnoreExclusion).length, api.calls.filter(([name]) => name === "countContentTypes").length];
  for (const n of rounds()) assert.ok(n > 1 && n <= most, `${n} rounds`);
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), seconds);
  await pause(t, store);
  const done = rounds();
  await pause(t, store);
  assert.deepEqual(rounds(), done, "nothing more is counted once it stopped");
});

test("hidden requests Marasi stores after announcing them are still counted", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: [pair(1)], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  store.onRequest(armory(2));
  await pause(t, store);
  assert.equal(hiddenCount(get(store)), 0);
  // Its queue drains over several counts.
  for (let n = 2; n <= 4; n++) {
    api.capture(armory(n));
    await pause(t, store);
  }
  assert.equal(hiddenCount(get(store)), 3);
});

test("a project whose first read fails recovers by itself, and lets no hidden request in meanwhile", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: [pair(1), armory(2)], ...hiding });
  const read = api.queryTraffic;
  let reads = 0;
  const fail = async () => {
    reads++;
    throw new Error("service timeout");
  };
  api.queryTraffic = fail;
  const store = createLedgerStore(api);
  await store.populate();
  sendRun(store, api, 3, 3);
  api.capture(pair(4));
  store.onRequest(pair(4));
  store.flush();
  store.selectAll();
  assert.deepEqual(ids(get(store)), []);
  assert.equal(get(store).results.excluded, null);

  // It fails again, and a query Marasi refuses doesn't stop the retries.
  t.mock.timers.tick(RETRY_MAX_MS);
  await store.settled();
  assert.ok(reads > 1);
  api.queryTraffic = read;
  await store.runQuery("bad");
  t.mock.timers.tick(RETRY_MAX_MS);
  await store.settled();
  assert.deepEqual(ids(get(store)), [idOf(4), idOf(1)]);
  assert.equal(hiddenCount(get(store)), 2);
  store.selectAll();
  assert.deepEqual(selectionSpec(get(store)).source_exclusion, ["armory"]);

  const calls = pageCalls(api).length;
  t.mock.timers.tick(RETRY_MAX_MS);
  await store.settled();
  assert.equal(pageCalls(api).length, calls, "it stops once the rows are in");

  store.clear();
  api.queryTraffic = fail;
  await store.populate();
  store.clear();
  reads = 0;
  t.mock.timers.tick(RETRY_MAX_MS);
  await store.settled();
  assert.equal(reads, 0, "a closed project isn't read again");
});

test("⌘A while a query is being cleared selects that query's matches, not the live view", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = fakeApi({ traffic: pairs(4), queries: { even: (p) => p.Number % 2 === 0 } });
  const store = createLedgerStore(api);
  await store.populate();
  await store.runQuery("even");
  const read = api.queryTraffic;
  api.queryTraffic = async () => {
    throw new Error("service timeout");
  };
  const clearing = store.clearQuery();
  store.selectAll();
  assert.equal(selectionSpec(get(store)).query, "even");
  await clearing;
  // The live rows couldn't be read, so the query's stay, on their own.
  api.capture(pair(5));
  store.onRequest(pair(5));
  store.flush();
  assert.deepEqual(ids(get(store)), [idOf(4), idOf(2)]);
  store.selectAll();
  assert.deepEqual([selectionSpec(get(store)).query, selectionSpec(get(store)).as_of], ["even", idOf(4)]);

  api.queryTraffic = read;
  t.mock.timers.tick(RETRY_MAX_MS);
  await store.settled();
  assert.equal(tableRows(get(store)).length, 5);
  assert.equal(get(store).selection.query, null);
  store.selectAll();
  assert.equal(selectionSpec(get(store)).query, "");
});

test("saving the hidden sources gives the project its own choice and leaves its content types alone", async () => {
  const api = fakeApi({ traffic: [pair(1), armory(2), launched(3), armory(4, { ContentType: "image/png" })], defaultExclusion: ["image/*"], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  assert.deepEqual([get(store).sourceExclusion, get(store).ownSources, get(store).sourcesSupported], [["armory"], false, true]);
  store.selectAll();
  await store.saveSources(["launchpad"]);
  const state = get(store);
  assert.deepEqual(ids(state), [idOf(2), idOf(1)]);
  assert.equal(hiddenCount(state), 2);
  assert.deepEqual([state.sourceExclusion, state.ownSources, state.ownExclusion], [["launchpad"], true, false]);
  assert.equal(state.selection.query, null, "⌘A was made under the old choice");
  assert.equal(api.calls.some(([name]) => name === "setExclusion"), false);

  api.setSources = async () => {
    throw new Error("service refused");
  };
  await assert.rejects(store.saveSources([]), /service refused/);
  assert.deepEqual(get(store).sourceExclusion, ["launchpad"]);
});

test("resetting the sources follows the default again and leaves the content types alone", async () => {
  const api = fakeApi({ traffic: [pair(1), armory(2), launched(3)], exclusion: ["text/css"], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  await store.saveSources(["launchpad"]);
  await store.loadTypeCounts();
  api.calls.length = 0;
  await store.resetSources();
  await store.settled();
  const state = get(store);
  assert.deepEqual([state.sourceExclusion, state.ownSources], [["armory"], false]);
  assert.deepEqual([state.exclusion, state.ownExclusion], [["text/css"], true]);
  assert.deepEqual(ids(state), [idOf(3), idOf(1)]);
  assert.equal(api.calls.some(([name]) => name === "resetExclusion"), false);
  assert.ok(api.calls.some(([name]) => name === "countContentTypes"), "the menu's counts leave out the sources");
});

test("editing the default sources changes a project that follows them, and no other", async () => {
  const api = fakeApi({ traffic: [pair(1), armory(2), launched(3)], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  assert.deepEqual(await store.loadDefaultSources(), ["armory"]);
  await store.saveDefaultSources(["launchpad"]);
  assert.deepEqual([get(store).defaultSources, get(store).sourceExclusion, get(store).ownSources], [["launchpad"], ["launchpad"], false]);
  assert.deepEqual(ids(get(store)), [idOf(2), idOf(1)]);

  await store.saveSources(["armory"]);
  api.calls.length = 0;
  await store.saveDefaultSources([]);
  assert.deepEqual([get(store).defaultSources, get(store).sourceExclusion, get(store).ownSources], [[], ["armory"], true]);
  assert.deepEqual(api.calls, [["setDefaultSources", []]]);

  store.clear();
  assert.deepEqual(get(store).defaultSources, [], "a project switch keeps the app default");
});

test("hidden sources that can't be read are never overwritten, and a retry reads them", async () => {
  const api = fakeApi({ traffic: [pair(1), armory(2)], ...hiding });
  const read = api.getSources;
  api.getSources = async () => {
    throw new Error("service timeout");
  };
  const store = createLedgerStore(api);
  await store.populate();
  assert.deepEqual([get(store).exclusionLoaded, get(store).sourcesFailed, get(store).exclusionFailed], [true, true, false]);
  await assert.rejects(store.saveSources([]), /Couldn't read hidden sources/);
  assert.equal(api.calls.some(([name]) => name === "setSources"), false);
  api.getSources = read;
  assert.equal(await store.reloadExclusion(), true);
  assert.deepEqual([get(store).sourcesFailed, get(store).sourceExclusion], [false, ["armory"]]);
});

test("resync picks up the sources another client chose", async () => {
  const api = fakeApi({ traffic: [pair(1), armory(2)], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  await api.setSources([]);
  await store.resync();
  assert.deepEqual(ids(get(store)), [idOf(2), idOf(1)]);
  assert.deepEqual([get(store).sourceExclusion, get(store).ownSources], [[], true]);

  api.getSources = async () => {
    throw new Error("service timeout");
  };
  await store.resync();
  await assert.rejects(store.saveSources(["armory"]), /Couldn't read hidden sources/, "it may have changed again");
});

test("a Marasi that can't hide sources lists them, and nothing says they are hidden", async () => {
  const api = fakeApi({ traffic: [pair(1), armory(2)], sources: null });
  const store = createLedgerStore(api);
  await store.populate();
  sendRun(store, api, 3, 3);
  store.flush();
  assert.deepEqual(ids(get(store)), [idOf(3), idOf(2), idOf(1)]);
  assert.equal(hiddenCount(get(store)), 0);
  assert.equal(get(store).sourcesSupported, false);
  await store.saveDefaultSources(["armory", "launchpad"]);
  assert.deepEqual([get(store).defaultSources, get(store).sourceExclusion], [["armory", "launchpad"], []]);
});

test("sourceOf identifies rig traffic and hiding rig leaves it out of the table and ⌘A selection", async () => {
  const RIG_ID = "01980000-0000-7000-8000-000000000099";
  assert.equal(sourceOf({ request_builder: true }), "rig");
  assert.equal(sourceOf({ marasi_rig_id: RIG_ID }), "rig");
  assert.equal(sourceOf({ marasi_rig_id: "" }), null);
  assert.equal(sourceOf({ marasi_rig_id: "00000000-0000-0000-0000-000000000000" }), null);
  // Armory and Launchpad take precedence over rig metadata, matching db/traffic_source.go.
  assert.equal(sourceOf({ armory_run_id: "r1", marasi_rig_id: RIG_ID }), "armory");
  assert.equal(sourceOf({ launchpad_id: "l1", marasi_rig_id: RIG_ID }), "launchpad");

  const rigPair = (n, extra = {}) => pair(n, { Metadata: { request_builder: true, marasi_rig_id: RIG_ID }, ...extra });
  const api = fakeApi({ traffic: [pair(1), rigPair(2), launched(3)], ...hiding });
  const store = createLedgerStore(api);
  await store.populate();
  assert.deepEqual(ids(get(store)), [idOf(3), idOf(2), idOf(1)]);

  await store.saveSources(["rig"]);
  assert.deepEqual(ids(get(store)), [idOf(3), idOf(1)]);
  assert.equal(hiddenCount(get(store)), 1);
  store.selectAll();
  assert.deepEqual(selectionSpec(get(store)).source_exclusion, ["rig"]);

  // A live rig request stays out of the table while rig is excluded.
  const liveRig = rigPair(4);
  api.db.push(liveRig);
  store.onRequest(liveRig);
  store.flush();
  assert.deepEqual(ids(get(store)), [idOf(3), idOf(1)]);
});
