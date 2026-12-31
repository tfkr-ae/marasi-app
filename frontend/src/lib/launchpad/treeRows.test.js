import { test } from "node:test";
import assert from "node:assert/strict";
import { entryRows, groupLaunchpadsByHost, hostGroupId, launchpadHostsMeta, launchpadSummary, lengthKey, searchLaunchpads, statusKey } from "./treeRows.js";
import { mismatchedHostLabel } from "./hosts.js";
import { sitemapSegments } from "./urlContext.js";

const launchpad = { ID: "lp", Name: "Login", Description: "" };
const makeEntries = (n, status = () => 200) =>
  Array.from({ length: n }, (_, i) => ({ ID: `e${i + 1}`, StatusCode: status(i) }));
const describe = (rows) =>
  rows.map((row) =>
    row.kind === "entry"
      ? `#${row.index + 1}`
      : row.kind === "more"
        ? `more:${row.hidden}`
        : `group:${row.key}:${row.count}${row.open ? ":open" : ""}`,
  );

test("a long launchpad shows an earlier-entries row, then its last 10 in entry order", () => {
  const rows = entryRows({ launchpad, entries: makeEntries(25) });
  assert.deepEqual(describe(rows), [
    "more:15",
    "#16", "#17", "#18", "#19", "#20", "#21", "#22", "#23", "#24", "#25",
  ]);
});

test("rows are numbered in entry order, not by pair number", () => {
  const entries = [{ ID: "x", Number: 42 }, { ID: "y", Number: 7 }, { ID: "z", Number: 19 }];
  const rows = entryRows({ launchpad, entries });
  assert.deepEqual(rows.map((row) => [row.entry.Number, `#${row.index + 1}`]), [[42, "#1"], [7, "#2"], [19, "#3"]]);
  assert.equal(rows.at(-1).last, true);
});

test("a launchpad with 10 entries or fewer has no earlier-entries row", () => {
  const rows = describe(entryRows({ launchpad, entries: makeEntries(10) }));
  assert.equal(rows.length, 10);
  assert.ok(!rows.some((row) => row.startsWith("more")));
  assert.deepEqual(describe(entryRows({ launchpad, entries: makeEntries(11) })).slice(0, 2), ["more:1", "#2"]);
  assert.deepEqual(entryRows({ launchpad, entries: [] }), []);
});

test("showing more entries widens the window and shrinks the earlier row", () => {
  const rows = entryRows({ launchpad, entries: makeEntries(100), shownByList: { lp: 60 } });
  assert.deepEqual(describe(rows).slice(0, 2), ["more:40", "#41"]);
  assert.equal(rows.length, 61);
  assert.equal(rows[0].total, 100);
});

// 200, 200, 404, 200, pending (0), 500, 404.
const mixed = [200, 200, 404, 200, 0, 500, 404].map((code, i) => ({ ID: `e${i + 1}`, StatusCode: code }));

test("grouping by status files every entry into numeric status folders, pending last", () => {
  const rows = entryRows({ launchpad, entries: mixed, groupEntries: "status" });
  assert.deepEqual(describe(rows), ["group:200:3", "group:404:2", "group:500:1", "group:pending:1"]);
  assert.equal(rows[0].id, "lp:status:200");
  assert.equal(rows[0].mode, "status");
  assert.equal(rows[0].label, "200");
});

test("entry order mode (none) lists entries flat even when openGroups has saved folder states", () => {
  const rows = entryRows({ launchpad, entries: mixed, groupEntries: "none", openGroups: { "lp:status:200": true } });
  assert.deepEqual(describe(rows), ["#1", "#2", "#3", "#4", "#5", "#6", "#7"]);
});

test("the folder holding the selected entry opens by itself", () => {
  const rows = entryRows({ launchpad, entries: mixed, groupEntries: "status", selectedEntryId: "e3" });
  assert.deepEqual(describe(rows), ["group:200:3", "group:404:2:open", "#3", "#7", "group:500:1", "group:pending:1"]);
  assert.equal(rows[2].depth, 2);
  assert.equal(rows[2].list, "lp:status:404");
});

test("an explicitly toggled folder overrides the selection", () => {
  const rows = entryRows({
    launchpad, entries: mixed, groupEntries: "status", selectedEntryId: "e3",
    openGroups: { "lp:status:404": false, "lp:status:500": true },
  });
  assert.deepEqual(describe(rows), ["group:200:3", "group:404:2", "group:500:1:open", "#6", "group:pending:1"]);
});

test("each status folder is windowed like a launchpad", () => {
  const entries = makeEntries(30, () => 302);
  const rows = entryRows({ launchpad, entries, groupEntries: "status", openGroups: { "lp:status:302": true } });
  assert.deepEqual(describe(rows).slice(0, 3), ["group:302:30:open", "more:20", "#21"]);
  const more = entryRows({ launchpad, entries, groupEntries: "status", openGroups: { "lp:status:302": true }, shownByList: { "lp:status:302": 30 } });
  assert.deepEqual(describe(more).slice(0, 2), ["group:302:30:open", "#1"]);
});

test("the final entry of each list is marked last, for the End-of button", () => {
  const flat = entryRows({ launchpad, entries: makeEntries(5) });
  assert.deepEqual(flat.filter((row) => row.last).map((row) => row.entry.ID), ["e5"]);
  const grouped = entryRows({
    launchpad, entries: mixed, groupEntries: "status", openGroups: { "lp:status:200": true, "lp:status:404": true },
  });
  assert.deepEqual(grouped.filter((row) => row.last).map((row) => [row.list, row.entry.ID]), [
    ["lp:status:200", "e4"], ["lp:status:404", "e7"],
  ]);
});

test("search matches show only the matched entries, flat and unwindowed", () => {
  const rows = entryRows({ launchpad, entries: makeEntries(40), matchedEntries: [{ ID: "e2" }, { ID: "e39" }], groupEntries: "status" });
  assert.deepEqual(describe(rows), ["#2", "#39"]);
});

test("the window widens to show a selected entry from earlier in the list", () => {
  const rows = entryRows({ launchpad, entries: makeEntries(25), selectedEntryId: "e5" });
  assert.deepEqual(describe(rows).slice(0, 3), ["more:4", "#5", "#6"]);
  assert.equal(rows.length, 22);
});

test("a status folder's window widens to show its selected entry", () => {
  const entries = makeEntries(30, () => 302);
  const rows = entryRows({ launchpad, entries, groupEntries: "status", selectedEntryId: "e3" });
  assert.deepEqual(describe(rows).slice(0, 4), ["group:302:30:open", "more:2", "#3", "#4"]);
});

const state = (search, entryMatches = null) => ({
  search,
  launchpads: [
    { ID: "a", Name: "Login flow", Description: "auth checks" },
    { ID: "b", Name: "Orders", Description: "" },
    { ID: "c", Name: "Search", Description: "" },
  ],
  entriesByLaunchpad: {
    a: [{ ID: "a1", Method: "POST", Host: "x.test", Path: "/login" }],
    b: [
      { ID: "b1", Method: "GET", Host: "x.test", Path: "/orders/1" },
      { ID: "b2", Method: "DELETE", Host: "x.test", Path: "/orders/2" },
    ],
  },
  entrySearch: { matches: entryMatches },
});

test("without a search every launchpad is listed with all its entries", () => {
  const results = searchLaunchpads(state("  "));
  assert.deepEqual(
    results.map((r) => [r.launchpad.ID, r.entries.length, r.matchedEntries]),
    [["a", 1, null], ["b", 2, null], ["c", 0, null]],
  );
});

test("a name or description match lists the whole launchpad", () => {
  assert.deepEqual(searchLaunchpads(state("AUTH")).map((r) => [r.launchpad.ID, r.matchedEntries]), [["a", null]]);
});

test("entry matches come from Marasi's search, across every launchpad", () => {
  const results = searchLaunchpads(state("secret", { a: ["a1"], b: ["b2"] }));
  assert.deepEqual(
    results.map((r) => [r.launchpad.ID, r.matchedEntries.map((e) => e.ID), r.matchCount]),
    [["a", ["a1"], 1], ["b", ["b2"], 1]],
  );
});

test("a launchpad whose entries have not loaded still lists its match count", () => {
  const results = searchLaunchpads(state("secret", { c: ["c7", "c9"] }));
  assert.deepEqual(
    results.map((r) => [r.launchpad.ID, r.matchedEntries, r.matchCount]),
    [["c", [], 2]],
  );
});

test("a name match wins over entry matches in the same launchpad", () => {
  const results = searchLaunchpads(state("login", { a: ["a1"] }));
  assert.deepEqual(results.map((r) => [r.launchpad.ID, r.matchedEntries]), [["a", null]]);
});

test("a launchpad summary comes from its entry count and last status code", () => {
  assert.deepEqual(launchpadSummary({ EntryCount: 2, LastStatusCode: 404 }), { count: 2, lastStatus: 404 });
  // The newest entry has no response yet.
  assert.deepEqual(launchpadSummary({ EntryCount: 2, LastStatusCode: null }), { count: 2, lastStatus: 0 });
  assert.deepEqual(launchpadSummary({ EntryCount: 0, LastStatusCode: null }), { count: 0, lastStatus: null });
  assert.deepEqual(launchpadSummary({ ID: "x" }), { count: null, lastStatus: null });
});

test("statusKey files an unanswered entry by its launch outcome, not as pending", () => {
  const unanswered = { ID: "e", StatusCode: 0 };
  assert.equal(statusKey(unanswered, { Status: "cancelled" }), "cancelled");
  assert.equal(statusKey(unanswered, { Status: "failed", Reason: "network_error" }), "failed");
  assert.equal(statusKey(unanswered, { Status: "pending" }), "pending");
  assert.equal(statusKey(unanswered, null), "pending");
  // The stored outcome counts when no live launch is known.
  assert.equal(statusKey({ ...unanswered, Metadata: { launch: { status: "cancelled" } } }), "cancelled");
  // A response code wins: a failed launch stored as 502 files under 502.
  assert.equal(statusKey({ ID: "f", StatusCode: 502 }, { Status: "failed" }), "502");
});

test("grouped rows put a cancelled launch in a cancelled folder after the code folders", () => {
  const launchpad = { ID: "lp", Name: "Pad" };
  const entries = [
    { ID: "a", StatusCode: 200 },
    { ID: "b", StatusCode: 200 },
    { ID: "c", StatusCode: 0 },
    { ID: "d", StatusCode: 0 },
  ];
  const launches = { c: { Status: "cancelled" }, d: { Status: "pending" } };
  const rows = entryRows({
    launchpad,
    entries,
    groupEntries: "status",
    launchFor: (entry) => launches[entry.ID] ?? null,
  });
  const folders = rows.filter((row) => row.kind === "group").map((row) => row.key);
  assert.deepEqual(folders, ["200", "pending", "cancelled"]);
});

test("statusKey files an entry answered without a status apart from the pending ones", () => {
  assert.equal(statusKey({ StatusCode: 0, RespondedAt: "2026-12-24T09:00:00Z", Metadata: { raw: true } }), "no status");
  assert.equal(statusKey({ StatusCode: -1, RespondedAt: null }, { Status: "completed" }), "no status");
  assert.equal(statusKey({ StatusCode: -1, Metadata: { launch: { status: "completed" } } }), "no status");
  assert.equal(statusKey({ StatusCode: 0, RespondedAt: null }, { Status: "pending" }), "pending");
  assert.equal(statusKey({ StatusCode: -1 }, { Status: "cancelled" }), "cancelled");
});

test("lengthKey classifies answered entries at every byte-range boundary", () => {
  const cases = [
    ["0", "0 B"],
    [0, "0 B"],
    ["1", "< 256 B"],
    ["255", "< 256 B"],
    ["256", "256 B – 1 KB"],
    ["1023", "256 B – 1 KB"],
    ["1024", "1 – 4 KB"],
    ["4095", "1 – 4 KB"],
    ["4096", "4 – 16 KB"],
    ["16383", "4 – 16 KB"],
    ["16384", "16 – 64 KB"],
    ["65535", "16 – 64 KB"],
    ["65536", "64 – 256 KB"],
    ["262143", "64 – 256 KB"],
    ["262144", "256 KB – 1 MB"],
    ["1048575", "256 KB – 1 MB"],
    ["1048576", "> 1 MB"],
    [5_000_000, "> 1 MB"],
  ];
  for (const [length, expected] of cases) {
    assert.equal(lengthKey({ StatusCode: 200, Length: length }), expected, `length=${length}`);
  }
  // A raw launch that replied plainly without an HTTP status is answered by length.
  assert.equal(
    lengthKey({ StatusCode: 0, Length: "14", RespondedAt: "2026-12-24T09:00:00Z", Metadata: { raw: true } }),
    "< 256 B",
  );
  assert.equal(
    lengthKey({ StatusCode: 0, Length: "0", RespondedAt: "2026-12-24T09:00:00Z", Metadata: { raw: true } }),
    "0 B",
  );
  // A positive status code wins over a failed launch outcome, matching statusKey.
  assert.equal(lengthKey({ StatusCode: 502, Length: "120" }, { Status: "failed" }), "< 256 B");
});

test("lengthKey separates unanswered entries from 0 B into no response, pending, cancelled and failed", () => {
  // Marasi reports an unanswered pair's length as "0"; none of these may land in 0 B.
  assert.equal(lengthKey({ StatusCode: 0, Length: "0", RespondedAt: null }, { Status: "pending" }), "pending");
  assert.equal(lengthKey({ StatusCode: 0, Length: "0", RespondedAt: null }, null), "pending");
  assert.equal(lengthKey({ StatusCode: -1, Length: "0", RespondedAt: null }, { Status: "completed" }), "no response");
  assert.equal(
    lengthKey({ StatusCode: -1, Length: "0", RespondedAt: null, Metadata: { raw: true, launch: { status: "completed" } } }),
    "no response",
  );
  assert.equal(lengthKey({ StatusCode: -1, Length: "0" }, { Status: "cancelled" }), "cancelled");
  assert.equal(lengthKey({ StatusCode: 0, Length: "0", Metadata: { launch: { status: "cancelled" } } }), "cancelled");
  assert.equal(lengthKey({ StatusCode: 0, Length: "0" }, { Status: "failed", Reason: "network_error" }), "failed");
  assert.equal(lengthKey({ StatusCode: -1, Length: "0", Metadata: { launch: { status: "failed" } } }), "failed");
});

test("grouping by length orders buckets smallest to largest, then unanswered folders last", () => {
  const entries = [
    { ID: "fail", StatusCode: 0, Length: "0" },
    { ID: "big", StatusCode: 200, Length: "2097152" },
    { ID: "pend", StatusCode: 0, Length: "0" },
    { ID: "mid1", StatusCode: 200, Length: "2000" },
    { ID: "zero", StatusCode: 204, Length: "0" },
    { ID: "canc", StatusCode: -1, Length: "0" },
    { ID: "tiny", StatusCode: 200, Length: "42" },
    { ID: "mid2", StatusCode: 200, Length: "3000" },
    { ID: "noreply", StatusCode: -1, Length: "0", RespondedAt: null },
    { ID: "k1", StatusCode: 200, Length: "512" },
    { ID: "k4", StatusCode: 200, Length: "8000" },
    { ID: "k16", StatusCode: 200, Length: "32000" },
    { ID: "k64", StatusCode: 200, Length: "100000" },
    { ID: "k256", StatusCode: 200, Length: "500000" },
  ];
  const launches = {
    fail: { Status: "failed" },
    pend: { Status: "pending" },
    canc: { Status: "cancelled" },
    noreply: { Status: "completed" },
  };
  const rows = entryRows({
    launchpad,
    entries,
    groupEntries: "length",
    launchFor: (entry) => launches[entry.ID] ?? null,
  });
  assert.deepEqual(describe(rows), [
    "group:0 B:1",
    "group:< 256 B:1",
    "group:256 B – 1 KB:1",
    "group:1 – 4 KB:2",
    "group:4 – 16 KB:1",
    "group:16 – 64 KB:1",
    "group:64 – 256 KB:1",
    "group:256 KB – 1 MB:1",
    "group:> 1 MB:1",
    "group:no response:1",
    "group:pending:1",
    "group:cancelled:1",
    "group:failed:1",
  ]);
  assert.equal(rows[0].mode, "length");
  assert.equal(rows[0].id, "lp:length:0 B");
  assert.equal(rows[0].label, "0 B");
  assert.ok(!rows[0].muted);
  assert.equal(rows[9].id, "lp:length:no response");
  assert.equal(rows[9].muted, true);
  assert.equal(rows[12].muted, true);
});

test("length buckets auto-open for the selected entry, honor explicit collapse, window, and mark End-of", () => {
  const entries = Array.from({ length: 15 }, (_, i) => ({ ID: `e${i + 1}`, StatusCode: 200, Length: "2048" }));
  entries.push({ ID: "e16", StatusCode: 200, Length: "0" });

  // Auto-opens 1 – 4 KB and widens its window to show e3.
  const rows = entryRows({ launchpad, entries, groupEntries: "length", selectedEntryId: "e3" });
  assert.deepEqual(describe(rows).slice(0, 5), ["group:0 B:1", "group:1 – 4 KB:15:open", "more:2", "#3", "#4"]);
  const last = rows.find((row) => row.last);
  assert.equal(last.entry.ID, "e15");
  assert.equal(last.list, "lp:length:1 – 4 KB");
  assert.equal(last.label, "Login · 1 – 4 KB");
  assert.equal(last.depth, 2);

  // Explicit collapse overrides selection.
  const collapsed = entryRows({
    launchpad,
    entries,
    groupEntries: "length",
    selectedEntryId: "e3",
    openGroups: { "lp:length:1 – 4 KB": false },
  });
  assert.deepEqual(describe(collapsed), ["group:0 B:1", "group:1 – 4 KB:15"]);

  // Search matches remain flat and unwindowed.
  const matched = entryRows({
    launchpad,
    entries,
    matchedEntries: [{ ID: "e2" }, { ID: "e16" }],
    groupEntries: "length",
  });
  assert.deepEqual(describe(matched), ["#2", "#16"]);
});

test("sitemapSegments matches Marasi domain.SitemapPath normalization rules", () => {
  const cases = [
    ["decimal id", "/users/42", ["users", "{int}"]],
    ["uuid", "/orders/0193a1b2-7c3d-7e4f-8a9b-0c1d2e3f4a5b/items", ["orders", "{uuid}", "items"]],
    ["md5 hex (32)", "/assets/d41d8cd98f00b204e9800998ecf8427e", ["assets", "{hash}"]],
    [
      "sha1 (40) and sha256 (64)",
      "/da39a3ee5e6b4b0d3255bfef95601890afd80709/e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      ["{hash}", "{hash}"],
    ],
    ["32 decimal digits collapse to int before hash", "/12345678901234567890123456789012", ["{int}"]],
    ["version word stays", "/v1", ["v1"]],
    ["year collapses to int", "/2024", ["{int}"]],
    ["word with digits stays", "/getOrderHistory2024", ["getOrderHistory2024"]],
    ["escaped slash stays inside its segment", "/files/a%2Fb/raw", ["files", "a%2Fb", "raw"]],
    ["brackets stay unescaped alongside escaped slash", "/files/[id]/a%2Fb", ["files", "[id]", "a%2Fb"]],
    ["literal braces are escaped", "/{int}/a{b}", ["%7Bint%7D", "a%7Bb%7D"]],
    ["empty segments are dropped", "//a//b", ["a", "b"]],
    ["trailing slash is dropped", "/users/", ["users"]],
    ["root path has zero segments", "/", []],
    ["root with query has zero segments", "/?foo=bar", []],
    ["query string is stripped at first ?", "/search?q=1/2?x=3", ["search"]],
    ["segment case is preserved", "/Users", ["Users"]],
    ["other-length hex stays", "/abcdef0123", ["abcdef0123"]],
    ["escaped uuid collapses", "/%30193a1b2-7c3d-7e4f-8a9b-0c1d2e3f4a5b", ["{uuid}"]],
    ["escaped int collapses", "/users/%34%32", ["users", "{int}"]],
    ["stray percent is escaped", "/100%", ["100%25"]],
    ["space is escaped", "/hello world/42", ["hello%20world", "{int}"]],
    ["empty or missing path returns null (no path)", "", null],
    ["whitespace path returns null (no path)", "   ", null],
    ["missing path returns null", undefined, null],
  ];
  for (const [name, input, expected] of cases) {
    assert.deepEqual(sitemapSegments(input), expected, name);
  }
});

const describeUrl = (rows) =>
  rows.map((row) =>
    row.kind === "entry"
      ? `d${row.depth}:#${row.index + 1}`
      : row.kind === "more"
        ? `d${row.depth}:more:${row.hidden}`
        : `d${row.depth}:group:${row.label}:${row.count}${row.open ? ":open" : ""}`,
  );

test("URL context omits host for a single host (case-insensitively), collapses single-child chains, and sorts siblings alphabetically", () => {
  const entries = [
    { ID: "e1", Host: "API.example.com", Path: "/api/v1/users/42?role=admin" },
    { ID: "e2", Host: "api.example.com", Path: "/api/v1/orders/7" },
    { ID: "e3", Host: "api.example.com", Path: "/api/v1/users/99" },
    { ID: "e4", Host: "api.example.com", Path: "/health" },
  ];
  const closed = entryRows({ launchpad, entries, groupEntries: "url" });
  assert.deepEqual(describeUrl(closed), [
    "d1:group:/api/v1:3",
    "d1:group:/health:1",
  ]);
  assert.equal(closed[0].id, "lp:url:/api/v1");
  assert.equal(closed[0].mode, "url");
  assert.equal(closed[0].key, "/api/v1");

  const opened = entryRows({
    launchpad,
    entries,
    groupEntries: "url",
    openGroups: { "lp:url:/api/v1": true, "lp:url:/api/v1/users/{int}": true },
  });
  assert.deepEqual(describeUrl(opened), [
    "d1:group:/api/v1:3:open",
    "d2:group:/orders/{int}:1",
    "d2:group:/users/{int}:2:open",
    "d3:#1",
    "d3:#3",
    "d1:group:/health:1",
  ]);
  assert.equal(opened[2].id, "lp:url:/api/v1/users/{int}");
  assert.equal(opened[3].list, "lp:url:/api/v1/users/{int}");
  assert.equal(opened[3].label, "Login · /api/v1/users/{int}");
  assert.equal(opened[4].last, true);
});

test("URL context stops collapsing when a parent node holds direct entries", () => {
  const entries = [
    { ID: "e1", Host: "x.test", Path: "/api/users" },
    { ID: "e2", Host: "x.test", Path: "/api/users/42" },
    { ID: "e3", Host: "x.test", Path: "/api/users/99" },
  ];
  const rows = entryRows({
    launchpad,
    entries,
    groupEntries: "url",
    openGroups: { "lp:url:/api/users": true, "lp:url:/api/users/{int}": true },
  });
  assert.deepEqual(describeUrl(rows), [
    "d1:group:/api/users:3:open",
    "d2:#1",
    "d2:group:/{int}:2:open",
    "d3:#2",
    "d3:#3",
  ]);
  assert.equal(rows[1].last, true);
  assert.equal(rows[4].last, true);
});

test("URL context auto-expands when the entire launchpad collapses to a single folder unless explicitly closed", () => {
  const entries = [
    { ID: "e1", Host: "x.test", Path: "/api/v1/users/42?a=1" },
    { ID: "e2", Host: "x.test", Path: "/api/v1/users/99?a=2" },
  ];
  const auto = entryRows({ launchpad, entries, groupEntries: "url" });
  assert.deepEqual(describeUrl(auto), [
    "d1:group:/api/v1/users/{int}:2:open",
    "d2:#1",
    "d2:#2",
  ]);
  const explicitlyClosed = entryRows({
    launchpad,
    entries,
    groupEntries: "url",
    openGroups: { "lp:url:/api/v1/users/{int}": false },
  });
  assert.deepEqual(describeUrl(explicitlyClosed), ["d1:group:/api/v1/users/{int}:2"]);
});

test("URL context includes top-level host nodes when a launchpad hits multiple hosts (including distinct ports)", () => {
  const entries = [
    { ID: "e1", Host: "b.test", Path: "/api/v1/items/1" },
    { ID: "e2", Host: "a.test:8080", Path: "/api/v1/items/2" },
    { ID: "e3", Host: "a.test", Path: "/login" },
  ];
  const collapsed = entryRows({ launchpad, entries, groupEntries: "url" });
  assert.deepEqual(describeUrl(collapsed), [
    "d1:group:a.test:1",
    "d1:group:a.test:8080:1",
    "d1:group:b.test:1",
  ]);
  const expanded = entryRows({
    launchpad,
    entries,
    groupEntries: "url",
    selectedEntryId: "e2",
  });
  assert.deepEqual(describeUrl(expanded), [
    "d1:group:a.test:1",
    "d1:group:a.test:8080:1:open",
    "d2:group:/api/v1/items/{int}:1:open",
    "d3:#2",
    "d1:group:b.test:1",
  ]);
  assert.equal(expanded[1].id, "lp:url:a.test:8080");
  assert.equal(expanded[2].id, "lp:url:a.test:8080/api/v1/items/{int}");
});

test("URL context files root path under /, raw entries without path under no path last, and ignores custom Entry name", () => {
  const entries = [
    { ID: "e1", Host: "x.test", Path: "", Name: "Raw probe", Metadata: { raw: true } },
    { ID: "e2", Host: "x.test", Path: "/zzz", Name: "Custom admin note" },
    { ID: "e3", Host: "x.test", Path: "/", Name: "Homepage" },
    { ID: "e4", Host: "x.test", Path: "/users/42", Name: "IDOR attempt" },
  ];
  const rows = entryRows({
    launchpad,
    entries,
    groupEntries: "url",
    openGroups: { "lp:url:/users/{int}": true, "lp:url:no path": true },
  });
  assert.deepEqual(describeUrl(rows), [
    "d1:group:/:1",
    "d1:group:/users/{int}:1:open",
    "d2:#4",
    "d1:group:/zzz:1",
    "d1:group:no path:1:open",
    "d2:#1",
  ]);
});

test("URL context folders window their direct entries and widen to keep the selected entry visible", () => {
  const entries = Array.from({ length: 25 }, (_, i) => ({
    ID: `e${i + 1}`,
    Host: "x.test",
    Path: `/api/items/${i + 1}`,
  }));
  const rows = entryRows({ launchpad, entries, groupEntries: "url" });
  assert.deepEqual(describeUrl(rows).slice(0, 3), [
    "d1:group:/api/items/{int}:25:open",
    "d2:more:15",
    "d2:#16",
  ]);
  assert.equal(rows.at(-1).last, true);

  const widened = entryRows({ launchpad, entries, groupEntries: "url", selectedEntryId: "e4" });
  assert.deepEqual(describeUrl(widened).slice(0, 3), [
    "d1:group:/api/items/{int}:25:open",
    "d2:more:3",
    "d2:#4",
  ]);

  const paged = entryRows({
    launchpad,
    entries,
    groupEntries: "url",
    shownByList: { "lp:url:/api/items/{int}": 25 },
  });
  assert.deepEqual(describeUrl(paged).slice(0, 2), [
    "d1:group:/api/items/{int}:25:open",
    "d2:#1",
  ]);
});

test("search matches stay flat and unwindowed even when groupEntries is url", () => {
  const entries = Array.from({ length: 20 }, (_, i) => ({
    ID: `e${i + 1}`,
    Host: "x.test",
    Path: `/api/items/${i + 1}`,
  }));
  const rows = entryRows({
    launchpad,
    entries,
    matchedEntries: [{ ID: "e2" }, { ID: "e19" }],
    groupEntries: "url",
  });
  assert.deepEqual(describeUrl(rows), ["d1:#2", "d1:#19"]);
});

test("URL context puts no path last at every level in multi-host launchpads and respects an explicit ancestor collapse", () => {
  const entries = [
    { ID: "e1", Host: "", Path: "", Metadata: { raw: true } },
    { ID: "e2", Host: "a.test", Path: "", Metadata: { raw: true } },
    { ID: "e3", Host: "a.test", Path: "/zzz" },
    { ID: "e4", Host: "b.test", Path: "/api/v1/users/1" },
  ];
  const rows = entryRows({
    launchpad,
    entries,
    groupEntries: "url",
    openGroups: { "lp:url:a.test": true, "lp:url:b.test": false },
    selectedEntryId: "e4",
  });
  assert.deepEqual(describeUrl(rows), [
    "d1:group:a.test:2:open",
    "d2:group:/zzz:1",
    "d2:group:no path:1",
    "d1:group:b.test:1",
    "d1:group:no path:1",
  ]);
});

test("groupLaunchpadsByHost groups by primary host alphabetically with No host last, preserving launchpad order", () => {
  const results = [
    { launchpad: { ID: "lp1", Name: "Empty", Hosts: [] }, entries: [], matchedEntries: null },
    { launchpad: { ID: "lp2", Name: "Zeta 1", Hosts: ["zeta.test"] }, entries: [], matchedEntries: null },
    { launchpad: { ID: "lp3", Name: "API 1", Hosts: ["API.Test", "auth.test", "cdn.test"] }, entries: [], matchedEntries: null },
    { launchpad: { ID: "lp4", Name: "Zeta 2", Hosts: ["zeta.test", "other.test"] }, entries: [], matchedEntries: null },
    { launchpad: { ID: "lp5", Name: "Local Port", Hosts: ["api.test:8443"] }, entries: [], matchedEntries: null },
    { launchpad: { ID: "lp6", Name: "Literal No-Host", Hosts: ["no-host"] }, entries: [], matchedEntries: null },
    { launchpad: { ID: "lp7", Name: "Legacy", Hosts: null }, entries: [], matchedEntries: null },
  ];

  const groups = groupLaunchpadsByHost(results);
  assert.deepEqual(
    groups.map((g) => [g.id, g.host, g.label, g.noHost, g.count, g.extraHosts, g.items.map((i) => i.launchpad.ID)]),
    [
      ["host:api.test", "api.test", "api.test", false, 1, ["auth.test", "cdn.test"], ["lp3"]],
      ["host:api.test:8443", "api.test:8443", "api.test:8443", false, 1, [], ["lp5"]],
      ["host:no-host", "no-host", "no-host", false, 1, [], ["lp6"]],
      ["host:zeta.test", "zeta.test", "zeta.test", false, 2, ["other.test"], ["lp2", "lp4"]],
      ["no-host", null, "No host", true, 2, [], ["lp1", "lp7"]],
    ],
  );

  // Multi-host indicator metadata is exposed on items and via launchpadHostsMeta.
  const apiItem = groups[0].items[0];
  assert.deepEqual(apiItem.allHosts, ["api.test", "auth.test", "cdn.test"]);
  assert.deepEqual(apiItem.extraHosts, ["auth.test", "cdn.test"]);
  assert.deepEqual(launchpadHostsMeta(results[2].launchpad), {
    primaryHost: "api.test",
    extraHosts: ["auth.test", "cdn.test"],
    allHosts: ["api.test", "auth.test", "cdn.test"],
  });
  assert.deepEqual(launchpadHostsMeta(results[0].launchpad), {
    primaryHost: null,
    extraHosts: [],
    allHosts: [],
  });
  assert.equal(hostGroupId(results[0].launchpad), "no-host");
  assert.equal(hostGroupId(results[5].launchpad), "host:no-host");
});

test("searching with host grouping keeps matching launchpads in their host groups and hides groups with zero matches", () => {
  const filtered = searchLaunchpads({
    search: "orders",
    launchpads: [
      { ID: "a", Name: "Login", Description: "", Hosts: ["auth.test"] },
      { ID: "b", Name: "Orders", Description: "", Hosts: ["shop.test", "pay.test"] },
      { ID: "c", Name: "Scratch", Description: "", Hosts: [] },
    ],
    entriesByLaunchpad: {},
    entrySearch: { matches: null },
  });
  const groups = groupLaunchpadsByHost(filtered);
  assert.deepEqual(
    groups.map((g) => [g.host, g.items.map((i) => i.launchpad.ID)]),
    [["shop.test", ["b"]]],
  );
});

test("groupLaunchpadsByHost deduplicates and sorts extraHosts across multiple launchpads in one group", () => {
  const results = [
    { launchpad: { ID: "a", Name: "One", Hosts: ["127.0.0.1:9443", "172.17.0.2:9080", "127.0.0.1:9080"] }, entries: [], matchedEntries: null },
    { launchpad: { ID: "b", Name: "Two", Hosts: ["127.0.0.1:9443", "127.0.0.1:9080", "api.internal:8080"] }, entries: [], matchedEntries: null },
    { launchpad: { ID: "c", Name: "Three", Hosts: ["127.0.0.1:9443"] }, entries: [], matchedEntries: null },
  ];
  const [group] = groupLaunchpadsByHost(results);
  assert.deepEqual(group.extraHosts, ["127.0.0.1:9080", "172.17.0.2:9080", "api.internal:8080"]);
});

test("mismatchedHostLabel returns null on match, :port when only port differs, and full host otherwise", () => {
  assert.equal(mismatchedHostLabel("127.0.0.1:9443", "127.0.0.1:9443"), null);
  assert.equal(mismatchedHostLabel("API.Example.com", "api.example.com"), null);
  assert.equal(mismatchedHostLabel("127.0.0.1:9080", "127.0.0.1:9443"), ":9080");
  assert.equal(mismatchedHostLabel("[::1]:9080", "[::1]:9443"), ":9080");
  assert.equal(mismatchedHostLabel("127.0.0.1", "127.0.0.1:9443"), "127.0.0.1");
  assert.equal(mismatchedHostLabel("172.17.0.2:9080", "127.0.0.1:9443"), "172.17.0.2:9080");
  assert.equal(mismatchedHostLabel("", "127.0.0.1:9443"), null);
  assert.equal(mismatchedHostLabel("127.0.0.1:9080", null), null);
});

test("earlier-entries row reports distinct non-group hosts hidden above the window", () => {
  const entries = [
    { ID: "e1", StatusCode: 200, Host: "172.17.0.2:9080", Path: "/a" },
    { ID: "e2", StatusCode: 200, Host: "127.0.0.1:9080", Path: "/b" },
    { ID: "e3", StatusCode: 200, Host: "127.0.0.1:9080", Path: "/c" },
    ...Array.from({ length: 10 }, (_, i) => ({
      ID: `e${i + 4}`,
      StatusCode: 200,
      Host: "127.0.0.1:9443",
      Path: `/ok/${i}`,
    })),
  ];

  // Flat list under a Host group: hidden rows 1..3 hold two other hosts.
  const flatRows = entryRows({ launchpad, entries, hostGroupHost: "127.0.0.1:9443" });
  assert.equal(flatRows[0].kind, "more");
  assert.deepEqual(flatRows[0].hiddenExtraHosts, [
    { host: "127.0.0.1:9080", label: ":9080" },
    { host: "172.17.0.2:9080", label: "172.17.0.2:9080" },
  ]);

  // Status folder under a Host group carries the same hidden-host summary.
  const statusRows = entryRows({
    launchpad,
    entries,
    groupEntries: "status",
    openGroups: { "lp:status:200": true },
    hostGroupHost: "127.0.0.1:9443",
  });
  const moreRow = statusRows.find((row) => row.kind === "more");
  assert.deepEqual(moreRow.hiddenExtraHosts, [
    { host: "127.0.0.1:9080", label: ":9080" },
    { host: "172.17.0.2:9080", label: "172.17.0.2:9080" },
  ]);

  // Without a Host group (default flat view), hiddenExtraHosts stays empty.
  const noGroupRows = entryRows({ launchpad, entries });
  assert.deepEqual(noGroupRows[0].hiddenExtraHosts, []);
});
