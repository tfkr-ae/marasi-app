import { test } from "node:test";
import assert from "node:assert/strict";
import {
  curlCommand,
  filterMenu,
  markdownTable,
  menuAction,
  menuFor,
  narrowQuery,
  pairURL,
  selectionSummary,
  similarIDs,
} from "./rowMenu.js";
import { effectivePalette } from "./highlights.js";

const pair = (id, extra = {}) => ({
  ID: id,
  Scheme: "https",
  Host: "api.acme.test",
  Method: "GET",
  Path: `/v1/users/${id}`,
  StatusCode: 200,
  ContentType: "application/json",
  Metadata: {},
  ...extra,
});

const numbers = { a: 1, b: 2, c: 3, d: 4 };
const context = (extra = {}) => ({
  numberOf: (p) => numbers[p.ID],
  launchpads: [{ ID: "L1", Name: "Login" }],
  findings: [
    { ID: "F1", Title: "IDOR", Severity: "High", Requests: ["a", "b"] },
    { ID: "F2", Title: "XSS", Severity: "Low", Requests: ["a"] },
    { ID: "F3", Title: "CSRF", Severity: "Medium", Requests: [] },
  ],
  testCases: [{ ID: "T1", Title: "Auth", Requests: [] }],
  ...extra,
});

const item = (items, id) => {
  for (const it of items) {
    if (it?.id === id) return it;
    // ("sep".sub is String.prototype.sub.)
    const found = Array.isArray(it?.sub) && item(it.sub, id);
    if (found) return found;
  }
  return undefined;
};
const ids = (items) => items.filter((it) => it?.id).map((it) => it.id);
const unique = (values) => [...new Set(values)];

test("one pair: Launchpad, Armory, Drawing, Browser view, Finding, Test case, Note, Highlight, Copy, Query, Hide type, Select, Metadata, Delete", () => {
  const menu = menuFor([pair("a")], context());
  assert.deepEqual(ids(menu), [
    "launchpad",
    "armory",
    "drawing",
    "browser-view",
    "finding",
    "testcase",
    "note",
    "highlight",
    "copy",
    "query",
    "hide-type",
    "select",
    "metadata",
    "delete",
  ]);
  assert.equal(item(menu, "open"), undefined, "a right-click already opens the row in the drawer");
  assert.equal(item(menu, "note").label, "Add note…");
  assert.equal(item(menu, "metadata").disabled, false);
  assert.equal(item(menu, "lp-each"), undefined, "one each needs several pairs");
});

test("a streamed pair's row offers Open messages, a live one whose response hasn't started too", () => {
  const live = pair("a", { Streamed: { request: { framing: "grpc", ending: null }, response: null } });
  assert.deepEqual(ids(menuFor([live], context())).slice(0, 2), ["websocket", "launchpad"]);
  assert.equal(item(menuFor([live], context()), "websocket").label, "Open messages");
  assert.deepEqual(item(menuFor([live], context()), "websocket").action, { type: "websocket", id: "a" });
  assert.equal(item(menuFor([pair("b", { Streamed: null })], context()), "websocket"), undefined);
});

test("from a service without streamed on rows, a row offers Open messages once its full read showed streamed metadata", () => {
  const older = pair("a");
  assert.equal(item(menuFor([older], context()), "websocket"), undefined);
  assert.equal(item(menuFor([older], context({ streamedRead: "a" })), "websocket").label, "Open messages");
  assert.equal(item(menuFor([pair("b")], context({ streamedRead: "a" })), "websocket"), undefined);
});

test("a WebSocket upgrade row offers Open messages", () => {
  const ws = pair("a", { StatusCode: 101, Metadata: { protocol: "websocket" } });
  assert.deepEqual(ids(menuFor([ws], context())).slice(0, 2), ["websocket", "launchpad"]);
  assert.equal(item(menuFor([ws], context()), "websocket").label, "Open messages");
  assert.equal(item(menuFor([ws], context()), "websocket").actionId, "ledger.drawer-open.websocket.open-stream");
  assert.equal(item(menuFor([ws, pair("b")], context()), "websocket"), undefined);
});

test("several pairs: counts in the labels, bulk notes, metadata disabled", () => {
  const menu = menuFor([pair("a"), pair("b")], context());
  assert.equal(item(menu, "open"), undefined);
  assert.equal(item(menu, "lp-new").label, "New launchpad with 2 entries");
  assert.equal(item(menu, "lp-each").label, "2 launchpads, one each");
  assert.equal(item(menu, "armory").label, "Send 2 to Armory");
  assert.deepEqual(ids(item(menu, "note").sub), ["n-append", "n-clear"]);
  assert.equal(item(menu, "metadata").disabled, true);
  assert.equal(item(menu, "c-url").label, "2 URLs");
});

test("one launchpad each is disabled past 25 pairs", () => {
  const many = Array.from({ length: 26 }, (_, i) => pair(`p${i}`));
  assert.equal(item(menuFor(many, context()), "lp-each").disabled, true);
  assert.equal(item(menuFor(many.slice(0, 25), context()), "lp-each").disabled, false);
});

test("findings show checked when every pair is linked, mixed when some are, and unlink the linked ones", () => {
  const menu = menuFor([pair("a"), pair("b")], context());
  assert.equal(item(menu, "f-F1").checked, true);
  assert.equal(item(menu, "f-F2").checked, "mixed");
  assert.equal(item(menu, "f-F3").checked, false);
  assert.deepEqual(item(menu, "f-F1").action, { type: "link-finding", id: "F1", title: "IDOR" });
  assert.deepEqual(ids(item(menu, "f-unlink").sub), ["fu-F1", "fu-F2"]);
  assert.equal(item(menu, "finding").badge, 2);
  assert.equal(item(menu, "testcase").badge, null);
});

test("Launchpad, Finding and Test case put new, add and remove in their own submenus", () => {
  const one = menuFor([pair("a")], context());
  assert.deepEqual(ids(item(one, "launchpad").sub), ["lp-new", "lp-add", "lp-remove"]);
  assert.deepEqual(ids(item(one, "lp-add").sub), ["lp-L1"]);
  assert.deepEqual(ids(item(one, "lp-remove").sub), ["lpu-L1"]);
  assert.equal(item(one, "lp-add").label, "Add to launchpad");
  assert.equal(item(one, "lp-remove").label, "Remove from launchpad");
  const two = menuFor([pair("a"), pair("b")], context());
  assert.deepEqual(ids(item(two, "launchpad").sub), ["lp-new", "lp-each", "lp-add", "lp-remove"]);
  assert.deepEqual(ids(item(two, "finding").sub), ["f-new", "f-link", "f-unlink"]);
  assert.equal(item(two, "f-link").label, "Link to finding");
  assert.equal(item(two, "f-unlink").label, "Unlink from finding");
  assert.deepEqual(ids(item(two, "testcase").sub), ["t-new", "t-link"], "nothing linked, nothing to unlink");
  for (const sub of [item(one, "launchpad").sub, item(two, "finding").sub]) {
    assert.ok(!sub.some((it) => it?.heading), "no headings: each group is a submenu");
  }
});

test("with no launchpads, findings or test cases, their add submenus are disabled and say so", () => {
  const menu = menuFor([pair("a")], context({ launchpads: [], findings: [], testCases: [] }));
  assert.equal(item(menu, "lp-add").disabled, true);
  assert.equal(item(menu, "lp-add").hint, "No launchpads yet");
  assert.equal(item(menu, "lp-remove"), undefined);
  assert.equal(item(menu, "f-link").hint, "No findings yet");
  assert.equal(item(menu, "t-link").hint, "No test cases yet");
});

test("copying raw responses is disabled until a pair has one", () => {
  const pending = pair("a", { StatusCode: 0 });
  assert.equal(item(menuFor([pending], context()), "c-res").disabled, true);
  assert.equal(item(menuFor([pending, pair("b")], context()), "c-res").disabled, false);
});

// The Query submenu's items as { label, term }, its submenus as { label, sub }.
const shape = (items) =>
  items.map((it) =>
    it === "sep" ? "sep" : it.sub ? { label: it.label, sub: shape(it.sub) } : { label: it.label, term: it.action.term },
  );
const query = (pairs, extra = {}) => item(menuFor(pairs, context(extra)), "query");

test("a Status cell leads Query with its status terms", () => {
  const menu = query([pair("a")], { column: "status" });
  assert.equal(menu.label, "Query");
  assert.deepEqual(shape(menu.sub).slice(0, 5), [
    { label: "status_code = 200", term: "status_code = 200" },
    { label: "status_code != 200", term: "status_code != 200" },
    { label: "status_code < 200", term: "status_code < 200" },
    { label: "status_code > 200", term: "status_code > 200" },
    "sep",
  ]);
});

test("# and Size cells lead with the pair number and the length, each with < and >", () => {
  const one = [pair("a", { Number: 42, Length: "1534" })];
  const lead = (column, n) => shape(query(one, { column }).sub).slice(0, n);
  assert.deepEqual(lead("number", 5), [
    { label: "number = 42", term: "number = 42" },
    { label: "number != 42", term: "number != 42" },
    { label: "number < 42", term: "number < 42" },
    { label: "number > 42", term: "number > 42" },
    "sep",
  ]);
  assert.deepEqual(lead("size", 5), [
    { label: "length = 1534", term: "length = 1534" },
    { label: "length != 1534", term: "length != 1534" },
    { label: "length < 1534", term: "length < 1534" },
    { label: "length > 1534", term: "length > 1534" },
    "sep",
  ]);
  const pending = query([pair("a", { Number: 7, StatusCode: -1, Length: "" })], {});
  assert.equal(item(pending.sub, "q-length"), undefined, "no response, no length");
  assert.deepEqual(shape(item(pending.sub, "q-status_code").sub), [
    { label: "status_code:*", term: "status_code:*" },
    { label: "NOT status_code:*", term: "NOT status_code:*" },
  ]);
  assert.ok(item(pending.sub, "q-number"));
});

test("an empty Status cell (Marasi's -1) leads with status_code:* and NOT status_code:*", () => {
  const pending = pair("a", { StatusCode: -1 });
  assert.deepEqual(shape(query([pending], { column: "status" }).sub).slice(0, 3), [
    { label: "status_code:*", term: "status_code:*" },
    { label: "NOT status_code:*", term: "NOT status_code:*" },
    "sep",
  ]);
  const mixed = shape(query([pending, pair("b", { StatusCode: 200 })], { column: "status" }).sub);
  assert.deepEqual(mixed.slice(0, 6), [
    { label: "status_code = 200", term: "status_code = 200" },
    { label: "status_code != 200", term: "status_code != 200" },
    { label: "status_code < 200", term: "status_code < 200" },
    { label: "status_code > 200", term: "status_code > 200" },
    { label: "status_code:*", term: "status_code:*" },
    { label: "NOT status_code:*", term: "NOT status_code:*" },
  ]);
  const narrowed = shape(query([pending], { column: "status", query: "NOT status_code:*" }).sub);
  assert.ok(!narrowed.some((entry) => entry.term?.includes("status_code")), "applied, and its opposite, left out");
});

test("a Time cell leads with requested_at < and >; responded_at follows for a pair with a response", () => {
  const at = "2026-10-09T10:00:00.123456789Z";
  const back = "2026-10-09T10:00:01.5Z";
  const menu = query([pair("a", { RequestedAt: at, RespondedAt: back })], { column: "time" });
  assert.deepEqual(shape(menu.sub).slice(0, 3), [
    { label: `requested_at < "${at}"`, term: `requested_at < "${at}"` },
    { label: `requested_at > "${at}"`, term: `requested_at > "${at}"` },
    "sep",
  ]);
  assert.deepEqual(shape(item(menu.sub, "q-responded_at").sub), [
    { label: `responded_at < "${back}"`, term: `responded_at < "${back}"` },
    { label: `responded_at > "${back}"`, term: `responded_at > "${back}"` },
  ]);
  const pending = query([pair("a", { RequestedAt: at, RespondedAt: null })], {});
  assert.equal(item(pending.sub, "q-responded_at"), undefined, "no response, no responded_at");
  assert.deepEqual(
    shape(query([pair("a", { RequestedAt: at })], { column: "time", query: `requested_at > "${at}"` }).sub).slice(0, 2),
    [{ label: `requested_at < "${at}"`, term: `requested_at < "${at}"` }, "sep"],
    "an applied time term is left out",
  );
});

test("several picked pairs on a Time cell: before the earliest, after the latest", () => {
  const picked = [
    pair("a", { RequestedAt: "2026-10-09T10:00:02Z" }),
    pair("b", { RequestedAt: "2026-10-09T10:00:00.5Z" }),
    pair("c", { RequestedAt: "2026-10-09T10:00:01Z" }),
  ];
  assert.deepEqual(shape(query(picked, { column: "time" }).sub).slice(0, 3), [
    { label: 'requested_at < "2026-10-09T10:00:00.5Z"', term: 'requested_at < "2026-10-09T10:00:00.5Z"' },
    { label: 'requested_at > "2026-10-09T10:00:02Z"', term: 'requested_at > "2026-10-09T10:00:02Z"' },
    "sep",
  ]);
});

test("a Proto cell leads with client_protocol, then origin_protocol; scheme and upstream_proxy follow", () => {
  const routed = { Name: "burp", Address: "http://127.0.0.1:8080" };
  const one = [pair("a", { ClientProtocol: "h2", OriginProtocol: "http/1.1", Route: routed })];
  const menu = query(one, { column: "protocol" });
  assert.deepEqual(shape(menu.sub).slice(0, 5), [
    { label: 'client_protocol = "h2"', term: 'client_protocol = "h2"' },
    { label: 'client_protocol != "h2"', term: 'client_protocol != "h2"' },
    { label: 'origin_protocol = "http/1.1"', term: 'origin_protocol = "http/1.1"' },
    { label: 'origin_protocol != "http/1.1"', term: 'origin_protocol != "http/1.1"' },
    "sep",
  ]);
  assert.deepEqual(shape(item(menu.sub, "q-scheme").sub), [
    { label: 'scheme = "https"', term: 'scheme = "https"' },
    { label: 'scheme != "https"', term: 'scheme != "https"' },
  ]);
  assert.deepEqual(shape(item(menu.sub, "q-upstream_proxy").sub), [
    { label: 'upstream_proxy = "burp"', term: 'upstream_proxy = "burp"' },
    { label: 'upstream_proxy != "burp"', term: 'upstream_proxy != "burp"' },
  ]);
  const direct = query([pair("a", { Route: { Name: "", Address: "" } })], {});
  assert.equal(item(direct.sub, "q-upstream_proxy").sub[0].action.term, 'upstream_proxy = ""', "a direct pair");
});

test("fields the pair has no value for are left out", () => {
  const bare = query([pair("a", { Scheme: "", ClientProtocol: "", OriginProtocol: "", Route: null })], {
    column: "protocol",
  });
  for (const id of ["q-scheme", "q-client_protocol", "q-origin_protocol", "q-upstream_proxy"]) {
    assert.equal(item(bare.sub, id), undefined, id);
  }
  assert.equal(bare.sub[0].label, "host", "no Proto terms, so no divider");
});

test("with no column, the other value fields follow the first five", () => {
  const full = pair("a", {
    Number: 9,
    Length: "12",
    RequestedAt: "2026-10-09T10:00:00Z",
    RespondedAt: "2026-10-09T10:00:01Z",
    ClientProtocol: "h2",
    OriginProtocol: "h2",
    Route: { Name: "burp", Address: "" },
  });
  const labels = query([full], {}).sub.map((it) => it.label);
  assert.deepEqual(labels.slice(0, 5), ["host", "path", "method", "status_code", "content_type"]);
  for (const name of [
    "number",
    "requested_at",
    "responded_at",
    "length",
    "client_protocol",
    "origin_protocol",
    "scheme",
    "upstream_proxy",
  ]) {
    assert.ok(labels.indexOf(name) >= 5, name);
  }
});

test("a Path cell leads with the exact path and its folder; there is no sitemap term", () => {
  const menu = query([pair("a", { Host: "API.Acme.test", Path: "/v1/users/7?x=1" })], { column: "path" });
  assert.deepEqual(shape(menu.sub).slice(0, 5), [
    { label: 'path = "/v1/users/7?x=1"', term: 'path = "/v1/users/7?x=1"' },
    { label: 'path != "/v1/users/7?x=1"', term: 'path != "/v1/users/7?x=1"' },
    { label: 'path = "/v1/users/*"', term: 'path = "/v1/users/*"' },
    { label: 'path != "/v1/users/*"', term: 'path != "/v1/users/*"' },
    "sep",
  ]);
  assert.equal(item(menu.sub, "q-sitemap"), undefined);
  assert.ok(!filterMenu(menuFor([pair("a")], context()), "sitemap").length, "nowhere in the menu");
});

test("the folder is left out where it is every path", () => {
  const path = (p) =>
    shape(query([pair("a", { Path: p })], { column: "path" }).sub)
      .filter((it) => it.term?.startsWith("path"))
      .map((it) => it.term);
  assert.deepEqual(path("/login"), ['path = "/login"', 'path != "/login"']);
  assert.deepEqual(path("/v1/users/"), [
    'path = "/v1/users/"',
    'path != "/v1/users/"',
    'path = "/v1/users/*"',
    'path != "/v1/users/*"',
  ]);
});

test("several picked paths: the folders OR together like the paths, with != for up to three", () => {
  const terms = (paths, column = "path") =>
    shape(query(paths.map((p, i) => pair(`p${i}`, { Path: p })), { column }).sub)
      .filter((it) => it.term)
      .map((it) => it.term);
  assert.deepEqual(terms(["/v1/users/1", "/v1/users/2"]).slice(-2), ['path = "/v1/users/*"', 'path != "/v1/users/*"']);
  assert.deepEqual(terms(["/v1/users/1", "/v2/items/2", "/v3/a/3", "/v4/b/4"]).slice(4), [
    '(path = "/v1/users/*" OR path = "/v2/items/*" OR path = "/v3/a/*" OR path = "/v4/b/*")',
    'path != "/v1/users/*"',
    'path != "/v2/items/*"',
    'path != "/v3/a/*"',
  ]);
  const path = item(query([pair("a"), pair("b", { Path: "/v2/items/2" })], { column: "method" }).sub, "q-path");
  assert.equal(path, undefined, "a field that wasn't clicked still needs a shared folder");
});

test("an ordered term the query already has is left out, and only that one", () => {
  const lead = (q) =>
    shape(query([pair("a")], { column: "status", query: q }).sub)
      .filter((it) => it.term)
      .map((it) => it.term);
  assert.deepEqual(lead("status_code > 200"), ["status_code = 200", "status_code != 200", "status_code < 200"]);
  assert.deepEqual(lead("status_code < 200 AND status_code > 200"), ["status_code = 200", "status_code != 200"]);
});

test("Host, Method, Path and Type cells lead with their own field, the rest follow in submenus", () => {
  const one = [pair("a", { Path: "/v1/users/7?x=1" })];
  const lead = (column) => shape(query(one, { column }).sub).slice(0, 3);
  assert.deepEqual(lead("host"), [
    { label: 'host = "api.acme.test"', term: 'host = "api.acme.test"' },
    { label: 'host != "api.acme.test"', term: 'host != "api.acme.test"' },
    "sep",
  ]);
  assert.deepEqual(lead("method"), [
    { label: 'method = "GET"', term: 'method = "GET"' },
    { label: 'method != "GET"', term: 'method != "GET"' },
    "sep",
  ]);
  assert.deepEqual(lead("path").slice(0, 2), [
    { label: 'path = "/v1/users/7?x=1"', term: 'path = "/v1/users/7?x=1"' },
    { label: 'path != "/v1/users/7?x=1"', term: 'path != "/v1/users/7?x=1"' },
  ]);
  assert.deepEqual(lead("type"), [
    { label: 'content_type = "application/json"', term: 'content_type = "application/json"' },
    { label: 'content_type != "application/json"', term: 'content_type != "application/json"' },
    "sep",
  ]);
  const rest = query(one, { column: "method" }).sub.slice(3);
  assert.deepEqual(
    rest.map((it) => it.label).slice(0, 4),
    ["host", "path", "status_code", "content_type"],
    "the clicked field isn't repeated below the divider",
  );
  assert.ok(rest.every((it) => it.label !== "method"));
  assert.ok(item(rest, "q-scheme"));
  assert.deepEqual(shape(item(rest, "q-status_code").sub), [
    { label: "status_code = 200", term: "status_code = 200" },
    { label: "status_code != 200", term: "status_code != 200" },
    { label: "status_code < 200", term: "status_code < 200" },
    { label: "status_code > 200", term: "status_code > 200" },
  ]);
});

test("with no column, Query holds only the field submenus in a fixed order", () => {
  for (const column of [undefined, null]) {
    const menu = query([pair("a")], { column });
    assert.ok(menu.sub.every((it) => it.sub), "only submenus");
    assert.deepEqual(
      menu.sub.map((it) => it.label).slice(0, 5),
      ["host", "path", "method", "status_code", "content_type"],
    );
    assert.ok(menu.sub.some((it) => it.label === "scheme"));
  }
});

test("terms the query already has, and their opposites, are left out; an exhausted field goes", () => {
  const one = [pair("a")];
  const status = (q) => shape(query(one, { column: "status", query: q }).sub).filter((it) => it.term).map((it) => it.term);
  const ordered = ["status_code < 200", "status_code > 200"];
  assert.deepEqual(status('host = "api.acme.test" AND status_code = 200'), ordered, "= applied hides = and !=");
  assert.deepEqual(status("status_code != 200"), ordered, "!= applied hides its opposite too");
  const menu = query(one, {
    column: "status",
    query: 'status_code = 200 AND host = "api.acme.test" AND status_code < 200 AND status_code > 200',
  });
  assert.equal(menu.sub[0].label, "path", "no status terms left, so no divider either");
  assert.equal(item(menu.sub, "q-host"), undefined, "host has nothing left");
  for (const q of [
    "(status_code = 200)",
    "status_code = 200 OR status_code = 404",
    "method = \"GET\" OR status_code = 200",
    "NOT status_code = 200",
  ]) {
    assert.deepEqual(status(q), ["status_code = 200", "status_code != 200", ...ordered], `${q} doesn't count as applied`);
  }
});

test("several picked pairs: the clicked field ORs their values and drops up to three; other fields need a shared value", () => {
  const picked = [
    pair("a", { Host: "a.test" }),
    pair("b", { Host: "b.test", StatusCode: 404 }),
    pair("c", { Host: "c.test" }),
    pair("d", { Host: "d.test", StatusCode: 0 }),
  ];
  const menu = query(picked, { column: "host" });
  assert.deepEqual(shape(menu.sub).slice(0, 5), [
    {
      label: '(host = "a.test" OR host = "b.test" OR host = "c.test" OR host = "d.test")',
      term: '(host = "a.test" OR host = "b.test" OR host = "c.test" OR host = "d.test")',
    },
    { label: 'host != "a.test"', term: 'host != "a.test"' },
    { label: 'host != "b.test"', term: 'host != "b.test"' },
    { label: 'host != "c.test"', term: 'host != "c.test"' },
    "sep",
  ]);
  assert.deepEqual(
    menu.sub.slice(5, 9).map((it) => it.label),
    ["path", "method", "content_type", "scheme"],
    "statuses differ (and one pair has no status yet), so status is left out; the paths share only their folder",
  );
  assert.equal(item(menu.sub, "q-status_code"), undefined);
  assert.deepEqual(
    shape(query(picked, { column: "status" }).sub).slice(0, 6),
    [
      { label: "(status_code = 200 OR status_code = 404)", term: "(status_code = 200 OR status_code = 404)" },
      { label: "status_code != 200", term: "status_code != 200" },
      { label: "status_code != 404", term: "status_code != 404" },
      { label: "status_code:*", term: "status_code:*" },
      { label: "NOT status_code:*", term: "NOT status_code:*" },
      "sep",
    ],
    "the clicked field offers the values the pairs have, and status_code:* as one has none",
  );
});

test("under ⌘A the terms come from the right-clicked pair", () => {
  const loaded = [pair("a"), pair("b", { Host: "cdn.acme.test" })];
  const menu = query(loaded, { column: "host", all: true, count: 500, clicked: loaded[1] });
  assert.deepEqual(shape(menu.sub).slice(0, 2), [
    { label: 'host = "cdn.acme.test"', term: 'host = "cdn.acme.test"' },
    { label: 'host != "cdn.acme.test"', term: 'host != "cdn.acme.test"' },
  ]);
  assert.ok(item(menu.sub, "q-path"), "the clicked pair's other fields are offered too");
});

test("values are quoted as the grammar needs, and labels shorten long ones", () => {
  const long = `/search/${"x".repeat(80)}`;
  const menu = query([pair("a", { Path: long, Host: 'we"ird.test' })], { column: "path" });
  const [eq] = menu.sub;
  assert.equal(eq.action.term, `path = "${long}"`, "the term keeps the value whole");
  assert.ok(eq.label.length < 70, "the label shortens it");
  assert.match(eq.label, /^path = "\/search\/x+…"$/);
  assert.equal(item(menu.sub, "q-host").sub[0].action.term, 'host = "we\\"ird.test"');
  assert.equal(item(menu.sub, "q-status_code").sub[0].action.term, "status_code = 200", "numbers stay bare");
  const many = Array.from({ length: 30 }, (_, i) => pair(`p${i}`, { Host: `host-${i}.acme.test` }));
  const [group] = query(many, { column: "host" }).sub;
  assert.equal(group.action.term.split(" OR ").length, 30, "the OR group's term names every host");
  assert.ok(group.label.length <= 120, "its label is cut short");
});

test("Hide type is its own item beside Query", () => {
  const menu = menuFor([pair("a"), pair("b", { ContentType: "text/html" })], context());
  const at = ids(menu).indexOf("query");
  assert.equal(ids(menu)[at + 1], "hide-type");
  assert.deepEqual(
    item(menu, "hide-type").sub.map((it) => it.action),
    [
      { type: "hide-type", contentType: "application/json" },
      { type: "hide-type", contentType: "text/html" },
    ],
  );
  assert.equal(item(query([pair("a")]).sub, "x-application/json"), undefined, "no longer inside Query");
  assert.equal(item(menuFor([pair("a", { ContentType: "" })], context()), "hide-type"), undefined, "no type, no item");
});

test("filtering the row menu finds Query terms inside the field submenus", () => {
  const found = filterMenu(menuFor([pair("a")], context()), "status_code");
  assert.deepEqual(
    found.map((it) => it.action.term),
    ["status_code = 200", "status_code != 200", "status_code < 200", "status_code > 200"],
  );
  assert.deepEqual(found[0].trail, ["Query", "status_code"]);
});

test("highlight offers the pair's value and presence when it has one, only presence when it doesn't", () => {
  assert.deepEqual(shape(item(query([pair("a", { Highlight: 3 })]).sub, "q-highlight").sub), [
    { label: "highlight = 3", term: "highlight = 3" },
    { label: "highlight != 3", term: "highlight != 3" },
    { label: "highlight:*", term: "highlight:*" },
    { label: "NOT highlight:*", term: "NOT highlight:*" },
  ]);
  assert.deepEqual(shape(item(query([pair("a")]).sub, "q-highlight").sub), [
    { label: "highlight:*", term: "highlight:*" },
    { label: "NOT highlight:*", term: "NOT highlight:*" },
  ]);
});

test("note, finding, test case and launchpad offer only presence, as a row carries no ids", () => {
  const linked = pair("a", { Note: "idor?", Metadata: { has_note: 1, launchpad: true } });
  const sub = query([linked]).sub;
  for (const name of ["note", "finding", "test_case", "launchpad"]) {
    assert.deepEqual(shape(item(sub, `q-${name}`).sub), [
      { label: `${name}:*`, term: `${name}:*` },
      { label: `NOT ${name}:*`, term: `NOT ${name}:*` },
    ]);
  }
});

test("streamed offers presence, and a streamed pair its framings", () => {
  const streamed = pair("a", {
    Streamed: { request: { framing: "grpc", ending: "complete" }, response: { framing: "grpc-web", ending: null } },
  });
  const sub = query([streamed]).sub;
  assert.deepEqual(shape(item(sub, "q-streamed").sub), [
    { label: "streamed:*", term: "streamed:*" },
    { label: "NOT streamed:*", term: "NOT streamed:*" },
  ]);
  assert.deepEqual(shape(item(sub, "q-request_framing").sub), [
    { label: 'request_framing = "grpc"', term: 'request_framing = "grpc"' },
    { label: 'request_framing != "grpc"', term: 'request_framing != "grpc"' },
  ]);
  assert.deepEqual(shape(item(sub, "q-response_framing").sub), [
    { label: 'response_framing = "grpc-web"', term: 'response_framing = "grpc-web"' },
    { label: 'response_framing != "grpc-web"', term: 'response_framing != "grpc-web"' },
  ]);
  const plain = query([pair("b", { Streamed: null })]).sub;
  assert.ok(item(plain, "q-streamed"), "any pair can be found streamed or not");
  assert.equal(item(plain, "q-request_framing"), undefined, "framings only for a streamed pair");
  assert.equal(item(plain, "q-response_framing"), undefined);
  const live = query([pair("c", { Streamed: { request: { framing: "sse", ending: null }, response: null } })]).sub;
  assert.ok(item(live, "q-request_framing"));
  assert.equal(item(live, "q-response_framing"), undefined, "a response not streamed has no framing");
});

test(":* and NOT :* are each other's opposite when hiding applied terms", () => {
  const terms = (q) => shape(item(query([pair("a")], { query: q }).sub, "q-note")?.sub ?? []).map((it) => it.term);
  assert.deepEqual(terms("note:*"), [], "applied :* hides NOT :* too");
  assert.deepEqual(terms('host = "api.acme.test" AND NOT note:*'), [], "applied NOT :* hides :* too");
  assert.equal(item(query([pair("a")], { query: "note:*" }).sub, "q-note"), undefined, "the field goes");
  assert.deepEqual(terms("(note:*) OR highlight:*"), ["note:*", "NOT note:*"], "in parentheses or OR doesn't count");
  const hl = (q) => shape(item(query([pair("a", { Highlight: 2 })], { query: q }).sub, "q-highlight").sub).map((it) => it.term);
  assert.deepEqual(hl("highlight:*"), ["highlight = 2", "highlight != 2"], "the value terms stay");
  assert.deepEqual(hl("highlight != 2"), ["highlight:*", "NOT highlight:*"]);
});

test("the badges column leads with highlight, note, launchpad, streamed, the framings and finding", () => {
  const streamed = pair("a", {
    Highlight: 5,
    Streamed: { request: { framing: "connect", ending: null }, response: { framing: "connect", ending: null } },
  });
  const menu = query([streamed], { column: "badges" });
  const at = menu.sub.indexOf("sep");
  assert.deepEqual(shape(menu.sub.slice(0, at)).map((it) => it.term), [
    "highlight = 5",
    "highlight != 5",
    "highlight:*",
    "NOT highlight:*",
    "note:*",
    "NOT note:*",
    "launchpad:*",
    "NOT launchpad:*",
    "streamed:*",
    "NOT streamed:*",
    'request_framing = "connect"',
    'request_framing != "connect"',
    'response_framing = "connect"',
    'response_framing != "connect"',
    "finding:*",
    "NOT finding:*",
  ]);
  const rest = menu.sub.slice(at + 1).map((it) => it.label);
  assert.deepEqual(rest.slice(0, 5), ["host", "path", "method", "status_code", "content_type"]);
  assert.ok(rest.includes("test_case"), "test case follows in its submenu");
  assert.ok(!rest.includes("highlight") && !rest.includes("finding"), "the leading fields aren't repeated");
});

test("the metadata submenu offers =, != and :* for each single-value key, quoted as the grammar needs", () => {
  const menu = query([
    pair("a", { Metadata: { extension: "workshop", count: 5, flag: true, gone: null, "x-trace": "t1" } }),
  ]);
  assert.equal(menu.sub.at(-1).label, "metadata", "metadata comes after the other fields");
  assert.deepEqual(
    shape(item(menu.sub, "q-metadata").sub).map((it) => it.term ?? it),
    [
      'metadata.extension = "workshop"',
      'metadata.extension != "workshop"',
      "metadata.extension:*",
      "sep",
      "metadata.count = 5",
      "metadata.count != 5",
      "metadata.count:*",
      "sep",
      "metadata.flag = true",
      "metadata.flag != true",
      "metadata.flag:*",
      "sep",
      "metadata.gone = null",
      "metadata.gone != null",
      "metadata.gone:*",
      "sep",
      'metadata."x-trace" = "t1"',
      'metadata."x-trace" != "t1"',
      'metadata."x-trace":*',
    ],
  );
});

test("the metadata submenu skips the app's keys, nested objects and lists, and lists at most 10 keys", () => {
  const keys = (Metadata) => {
    const menu = item(query([pair("a", { Metadata })]).sub, "q-metadata");
    return menu ? unique(menu.sub.filter((it) => it.action).map((it) => it.action.term.split(/ |:/)[0])) : null;
  };
  assert.equal(
    keys({ has_note: 1, launchpad: "L1", intercepted: true, armory_run_id: "r1", websocket: { state: "open" }, tags: ["a"] }),
    null,
    "nothing qualifies, so no submenu",
  );
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`k${i}`, i]));
  assert.deepEqual(keys({ has_note: 1, ...many }), Array.from({ length: 10 }, (_, i) => `metadata.k${i}`));
});

test("keys the query has used up don't count toward the 10", () => {
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`k${i}`, i]));
  const menu = item(query([pair("a", { Metadata: many })], { query: "metadata.k0 = 0 metadata.k0:*" }).sub, "q-metadata");
  const keys = [...new Set(menu.sub.filter((it) => it.action).map((it) => it.action.term.split(/[ :]/)[0]))];
  assert.deepEqual(keys, Array.from({ length: 10 }, (_, i) => `metadata.k${i + 1}`));
});

test("a long metadata value is shortened in the label, kept whole in the term", () => {
  const long = "y".repeat(80);
  const [eq] = item(query([pair("a", { Metadata: { token: long } })]).sub, "q-metadata").sub;
  assert.equal(eq.action.term, `metadata.token = "${long}"`);
  assert.match(eq.label, /^metadata\.token = "y+…"$/);
  assert.ok(eq.label.length < 70);
});

test("metadata terms the query has, and their opposites, are left out, and the submenu goes when none are left", () => {
  const one = [pair("a", { Metadata: { extension: "workshop" } })];
  const terms = (q) => {
    const menu = item(query(one, { query: q }).sub, "q-metadata");
    return menu ? menu.sub.map((it) => it.action.term) : null;
  };
  assert.deepEqual(terms('metadata.extension != "workshop"'), ["metadata.extension:*"]);
  assert.deepEqual(terms("NOT metadata.extension:*"), ['metadata.extension = "workshop"', 'metadata.extension != "workshop"']);
  assert.equal(terms('metadata.extension = "workshop" AND metadata.extension:*'), null);
});

test("several picked pairs get metadata terms for a key they share; ⌘A uses the right-clicked pair", () => {
  const picked = [
    pair("a", { Metadata: { extension: "workshop", run: 1 } }),
    pair("b", { Metadata: { extension: "workshop", run: 2 } }),
  ];
  const terms = (pairs, extra) =>
    item(query(pairs, extra).sub, "q-metadata").sub.filter((it) => it.action).map((it) => it.action.term);
  assert.deepEqual(terms(picked), ['metadata.extension = "workshop"', 'metadata.extension != "workshop"', "metadata.extension:*"]);
  assert.deepEqual(terms(picked, { all: true, count: 500, clicked: picked[1] }).slice(-3), [
    "metadata.run = 2",
    "metadata.run != 2",
    "metadata.run:*",
  ]);
});

test("Query is disabled when every term is applied", () => {
  const menu = query([pair("a", { Path: "", ContentType: "" })], {
    query:
      'host = "api.acme.test" method = "GET" status_code = 200 status_code < 200 status_code > 200 ' +
      'scheme = "https" ' +
      "highlight:* note:* launchpad:* streamed:* finding:* test_case:*",
  });
  assert.equal(menu.disabled, true);
  assert.deepEqual(menu.sub, []);
});

test("the header sums up hosts, methods and status classes", () => {
  const summary = selectionSummary([
    pair("a"),
    pair("b", { Method: "POST", StatusCode: 500 }),
    pair("c", { Host: "cdn.acme.test", StatusCode: 0 }),
  ]);
  assert.deepEqual(summary, {
    count: 3,
    hosts: ["api.acme.test", "cdn.acme.test"],
    methods: [
      ["GET", 2],
      ["POST", 1],
    ],
    classes: [
      ["2xx", 1],
      ["5xx", 1],
    ],
  });
});

test("type-to-filter searches every action, submenus included, and shows where each lives", () => {
  const found = filterMenu(menuFor([pair("a")], context()), "curl");
  assert.deepEqual(
    found.map((it) => [it.trail, it.label]),
    [[["Copy"], "As a cURL command"]],
  );
  const idor = filterMenu(menuFor([pair("a")], context()), "idor").find((it) => it.id === "f-F1");
  assert.deepEqual(idor.trail, ["Finding", "Link to finding"], "a nested action shows its whole path");
  assert.ok(filterMenu(menuFor([pair("a")], context()), "launchpad").length >= 2);
});

test("the highlight swatches: 8 labelled from the palette, then None, marking the pairs' own", () => {
  const palette = effectivePalette([], { 3: "IDOR candidate" });
  const menu = menuFor([pair("a", { Highlight: 3 }), pair("b", { Highlight: 3 })], context({ palette }));
  const swatches = item(menu, "highlight").swatches;
  assert.deepEqual(
    swatches.map((s) => [s.label, s.color, s.checked]),
    [
      ["Red", "#ef4444", false],
      ["Orange", "#f97316", false],
      ["IDOR candidate", "#eab308", true],
      ["Green", "#22c55e", false],
      ["Cyan", "#06b6d4", false],
      ["Blue", "#3b82f6", false],
      ["Purple", "#a855f7", false],
      ["Pink", "#ec4899", false],
      ["None", null, false],
    ],
  );
  assert.deepEqual(swatches[2].action, { type: "highlight", number: 3 });
  assert.deepEqual(swatches[8].action, { type: "highlight", number: null });
});

test("a swatch some of the pairs have is mixed; None is checked when none have one", () => {
  const palette = effectivePalette([]);
  const mixed = item(menuFor([pair("a", { Highlight: 5 }), pair("b")], context({ palette })), "highlight");
  assert.equal(mixed.swatches[4].checked, "mixed");
  assert.equal(mixed.swatches[8].checked, "mixed");
  const plain = item(menuFor([pair("a")], context({ palette })), "highlight");
  assert.equal(plain.swatches[8].checked, true);
});

test("type-to-filter finds a swatch by its label", () => {
  const palette = effectivePalette([], { 3: "IDOR candidate" });
  const found = filterMenu(menuFor([pair("a")], context({ palette })), "idor cand");
  assert.deepEqual(
    found.map((it) => [it.trail, it.label, it.color]),
    [[["Highlight"], "IDOR candidate", "#eab308"]],
  );
});

test("narrowing appends a term; a query with OR is grouped first", () => {
  assert.equal(narrowQuery("", 'host = "x"'), 'host = "x"');
  assert.equal(narrowQuery("method = \"GET\" ", 'host = "x"'), 'method = "GET" AND host = "x"');
  assert.equal(
    narrowQuery('status_code = 500 OR status_code = 502', 'host = "x"'),
    '(status_code = 500 OR status_code = 502) AND host = "x"',
  );
  assert.equal(
    narrowQuery("(status_code = 500 OR status_code = 502)", 'host = "x"'),
    '(status_code = 500 OR status_code = 502) AND host = "x"',
    "an OR already inside parentheses isn't grouped again",
  );
  assert.equal(narrowQuery('note:"OR"', 'host = "x"'), 'note:"OR" AND host = "x"', "an OR inside quotes isn't one");
});

test("a chosen OR group isn't offered again while the query has it on its own", () => {
  const picked = [pair("a"), pair("b", { StatusCode: 404 })];
  const group = "(status_code = 200 OR status_code = 404)";
  const lead = (q) =>
    shape(query(picked, { column: "status", query: q }).sub)
      .filter((it) => it.term)
      .map((it) => it.term);
  const all = [group, "status_code != 200", "status_code != 404"];
  assert.deepEqual(lead(""), all);
  assert.deepEqual(lead(narrowQuery("", group)), all.slice(1));
  assert.deepEqual(lead(narrowQuery(narrowQuery("", group), 'host = "a.test"')), all.slice(1), "then narrowed again");
  for (const q of [`NOT ${group}`, `${group} OR method = "GET"`, `(${group} AND method = "GET")`]) {
    assert.deepEqual(lead(q), all, `${q} doesn't count as applied`);
  }
});

test("Select finds the loaded rows like the selection", () => {
  const rows = [
    pair("a"),
    pair("b", { Host: "cdn.acme.test", StatusCode: 404 }),
    pair("c", { Path: "/v1/users/a" }),
    pair("d", { Highlight: 3 }),
  ];
  const chosen = [rows[0]];
  assert.deepEqual(similarIDs("host", rows, chosen), ["a", "c", "d"]);
  assert.deepEqual(similarIDs("endpoint", rows, chosen), ["a", "c"]);
  assert.deepEqual(similarIDs("status", rows, [rows[1]]), ["b"]);
  assert.deepEqual(similarIDs("highlight", rows, [rows[3]]), ["d"]);
  assert.deepEqual(similarIDs("invert", rows, chosen), ["b", "c", "d"]);
});

test("copy formats: URL, Markdown table and cURL", () => {
  assert.equal(pairURL(pair("a")), "https://api.acme.test/v1/users/a");
  assert.equal(
    markdownTable([pair("a"), pair("b", { StatusCode: 0 })], (p) => numbers[p.ID]),
    [
      "| # | Method | URL | Status |",
      "|---|---|---|---|",
      "| 1 | GET | https://api.acme.test/v1/users/a | 200 |",
      "| 2 | GET | https://api.acme.test/v1/users/b | — |",
    ].join("\n"),
  );
  const raw = "POST /login HTTP/1.1\r\nHost: api.acme.test\r\nContent-Type: application/json\r\n\r\n{\"u\":\"it's\"}";
  assert.equal(
    curlCommand(pair("a", { Method: "POST", Path: "/login" }), raw),
    [
      "curl -X POST 'https://api.acme.test/login'",
      "  -H 'Content-Type: application/json'",
      "  --data-raw '{\"u\":\"it'\\''s\"}'",
    ].join(" \\\n"),
  );
});

test("cURL for an HTTP/2 request asks for HTTP/2 and leaves out the pseudo-header fields", () => {
  const raw = "GET /me HTTP/2\r\n:scheme: https\r\n:authority: api.acme.test\r\naccept: */*\r\n\r\n";
  assert.equal(
    curlCommand(pair("a", { Method: "GET", Path: "/me" }), raw),
    ["curl --http2 -X GET 'https://api.acme.test/me'", "  -H 'accept: */*'"].join(" \\\n"),
  );
});

test("Note: one pair adds or edits it; several append a note or clear them", () => {
  const menu = menuFor([pair("a"), pair("b")], context());
  assert.equal(item(menu, "note").label, "Note");
  assert.equal(item(menu, "n-append").label, "Append a note…");
  assert.deepEqual(item(menu, "n-append").action, { type: "append-note" });
  assert.equal(item(menu, "n-clear").label, "Clear notes…");
  assert.deepEqual(item(menu, "n-clear").action, { type: "clear-notes" });
  assert.equal(item(menu, "n-clear").danger, true);
  assert.equal(item(menuFor([pair("a", { Metadata: { has_note: 1 } })], context()), "note").label, "Edit note…");
});

test("Remove from launchpad lists the launchpads", () => {
  const menu = menuFor([pair("a")], context({ launchpads: [{ ID: "L1", Name: "Login" }, { ID: "L2", Name: "" }] }));
  assert.deepEqual(ids(item(menu, "lp-remove").sub), ["lpu-L1", "lpu-L2"]);
  assert.deepEqual(item(menu, "lpu-L1").action, { type: "remove-from-launchpad", id: "L1", name: "Login" });
  assert.equal(item(menu, "lpu-L2").label, "Untitled launchpad");
});

test("labels say whether they act on one request or the whole selection", () => {
  const one = menuFor([pair("a")], context());
  assert.equal(item(one, "c-url").label, "URL");
  assert.equal(item(one, "c-curl").label, "As a cURL command");
  assert.equal(item(one, "c-md").label, "As a Markdown table");
  assert.equal(item(one, "c-numbers").label, "Request number");
  const three = menuFor([pair("a"), pair("b"), pair("c")], context());
  assert.equal(item(three, "c-url").label, "3 URLs");
  assert.equal(item(three, "c-curl").label, "3 requests as cURL commands");
  assert.equal(item(three, "c-md").label, "3 requests as a Markdown table");
  assert.equal(item(three, "c-numbers").label, "3 request numbers");
  assert.equal(item(three, "f-new").label, "New finding with 3 requests");
});

test("Delete from project comes last and names the count", () => {
  const one = menuFor([pair("a")], context());
  assert.equal(ids(one).at(-1), "delete");
  assert.equal(item(one, "delete").label, "Delete from project…");
  assert.deepEqual(item(one, "delete").action, { type: "delete" });
  assert.equal(item(one, "delete").danger, true);
  assert.equal(item(menuFor([pair("a"), pair("b")], context()), "delete").label, "Delete 2 from project…");
});

// The launchpad store's pending launches: each launch's ID is its pair's.
const launching = (...launches) => ({
  pendingLaunches: launches.map(([id, launchpadId]) => ({ ID: id, LaunchpadID: launchpadId, Status: "pending" })),
});

test("Delete is greyed with the count when the selection holds pairs still launching", () => {
  const menu = menuFor([pair("a"), pair("b"), pair("c")], context(launching(["a", "L1"], ["c", "L2"], ["z", "L1"])));
  assert.equal(item(menu, "delete").disabled, true);
  assert.equal(item(menu, "delete").hint, "2 launching");
  assert.ok(!item(menuFor([pair("b")], context(launching(["a", "L1"]))), "delete").disabled);
});

test("a ⌘A selection's Delete stays enabled: Marasi says which pairs are launching", () => {
  const menu = menuFor([pair("a"), pair("b")], context({ all: true, count: 1200, ...launching(["a", "L1"]) }));
  assert.ok(!item(menu, "delete").disabled);
  assert.ok(!item(menu, "lpu-L1").disabled);
});

test("Remove from a launchpad is greyed for the pairs launched from it, not from others", () => {
  const launchpads = [
    { ID: "L1", Name: "Login" },
    { ID: "L2", Name: "Signup" },
  ];
  const menu = menuFor([pair("a"), pair("b")], context({ launchpads, ...launching(["a", "L1"], ["b", "L1"]) }));
  assert.equal(item(menu, "lpu-L1").disabled, true);
  assert.equal(item(menu, "lpu-L1").hint, "2 launching");
  assert.ok(!item(menu, "lpu-L2").disabled, "a pair launched from Login can leave Signup");
});

test("a ⌘A selection names its count, and actions that need each pair wait for them all", () => {
  const menu = menuFor([pair("a"), pair("b")], context({ all: true, count: 1200 }));
  assert.equal(item(menu, "lp-new").label, "New launchpad with 1,200 entries");
  assert.equal(item(menu, "delete").label, "Delete 1,200 from project…");
  assert.equal(item(menu, "lp-each").disabled, true);
  assert.equal(item(menu, "armory").disabled, true);
  assert.equal(item(menu, "copy").disabled, true);
  assert.equal(item(menu, "f-new").disabled, true);
  assert.equal(item(menu, "t-new").disabled, true);
  assert.equal(item(menu, "lp-L1").disabled, undefined, "bulk links still run");
  assert.equal(item(menu, "f-F3").checked, undefined, "link states are unknown");
  assert.deepEqual(ids(item(menu, "f-unlink").sub), ["fu-F1", "fu-F2", "fu-F3"], "any finding can be unlinked");
  assert.ok(item(menu, "highlight").swatches.every((swatch) => swatch.checked === undefined));

  const counting = menuFor([pair("a"), pair("b")], context({ all: true, count: null }));
  assert.equal(item(counting, "lp-new").label, "New launchpad with all entries");

  const loaded = menuFor([pair("a"), pair("b")], context({ all: true, count: 2 }));
  assert.equal(item(loaded, "armory").disabled, false, "every pair is loaded");
  assert.equal(item(loaded, "f-F1").checked, true);
});

test("a shortcut finds its menu action, disabled with the reason when the menu disables it or its submenu", () => {
  const all = menuFor([pair("a"), pair("b")], context({ all: true, count: 1200 }));
  for (const id of [
    "ledger.drawer-open.send-to-armory",
    "ledger.drawer-open.create-finding",
    "ledger.drawer-open.create-test-case",
    "ledger.drawer-open.copy-url",
    "ledger.drawer-open.copy-raw-request",
  ]) {
    assert.deepEqual(menuAction(all, id).disabled, true, id);
    assert.equal(menuAction(all, id).hint, "Not for all matching", id);
  }
  assert.deepEqual(menuAction(all, "ledger.drawer-open.send-to-launchpad"), {
    action: { type: "new-launchpad" },
    disabled: false,
    hint: undefined,
  });

  const two = menuFor([pair("a"), pair("b")], context());
  assert.deepEqual(menuAction(two, "ledger.drawer-open.copy-url"), {
    action: { type: "copy", what: "urls" },
    disabled: false,
    hint: undefined,
  });
  const pending = menuFor([pair("a", { StatusCode: 0 })], context());
  assert.equal(menuAction(pending, "ledger.drawer-open.copy-raw-response").hint, "No response yet");
  assert.equal(menuAction(two, "no.such.action"), null);
});

test("type-to-filter keeps a disabled submenu's actions disabled", () => {
  const all = menuFor([pair("a"), pair("b")], context({ all: true, count: 1200 }));
  const found = filterMenu(all, "raw requests");
  assert.equal(found.length, 1);
  assert.equal(found[0].disabled, true);
  assert.equal(found[0].hint, "Not for all matching");
});

test("Select offers each highlight the selection has", () => {
  const palette = effectivePalette(null, { 3: "IDOR" });
  const none = menuFor([pair("a"), pair("b")], context({ palette }));
  assert.equal(item(none, "s-highlight-3"), undefined);

  const one = menuFor([pair("a", { Highlight: 3 }), pair("b")], context({ palette }));
  assert.equal(item(one, "s-highlight-3").label, "All with this highlight");
  assert.deepEqual(item(one, "s-highlight-3").action, { type: "select", kind: "highlight", number: 3 });

  const two = menuFor([pair("a", { Highlight: 3 }), pair("b", { Highlight: 1 }), pair("c", { Highlight: 3 })], context({ palette }));
  assert.equal(item(two, "s-highlight-3").label, "All with highlight IDOR");
  assert.equal(item(two, "s-highlight-1").label, "All with highlight Red");

  const rows = [pair("a", { Highlight: 3 }), pair("b", { Highlight: 1 }), pair("c", { Highlight: 3 })];
  assert.deepEqual(similarIDs("highlight", rows, rows, 3), ["a", "c"]);
});

test("actions that would change nothing are disabled, with a reason", () => {
  const palette = effectivePalette([]);
  const plain = menuFor([pair("a"), pair("b")], context({ palette }));
  const swatches = item(plain, "highlight").swatches;
  assert.equal(swatches[8].disabled, true, "None, with nothing highlighted");
  assert.equal(swatches[8].hint, "Nothing to clear");
  assert.equal(swatches[0].disabled, false);
  assert.equal(item(plain, "n-clear").disabled, true, "Clear notes, with no notes");
  assert.equal(item(plain, "n-clear").hint, "No notes to clear");
  assert.equal(item(plain, "f-F1").disabled, true, "a finding every pair is linked to");
  assert.equal(item(plain, "f-F1").hint, "Already linked");
  assert.equal(item(plain, "f-F2").disabled, false);

  const red = item(menuFor([pair("a", { Highlight: 1 }), pair("b", { Highlight: 1 })], context({ palette })), "highlight");
  assert.equal(red.swatches[0].disabled, true, "a highlight every pair already has");
  assert.equal(red.swatches[8].disabled, false);

  const noted = menuFor([pair("a", { Metadata: { has_note: 1 } }), pair("b")], context());
  assert.equal(item(noted, "n-clear").disabled, false);
});

test("under a partly loaded selection nothing is disabled for being a no-op", () => {
  const menu = menuFor([pair("a"), pair("b")], context({ all: true, count: 1200 }));
  assert.ok(item(menu, "highlight").swatches.every((s) => !s.disabled));
  assert.equal(item(menu, "n-clear").disabled, false);
});

test("Copy browser view URL is for one pair with a response that is not a WebSocket upgrade", () => {
  const view = (pairs) => item(menuFor(pairs, context()), "browser-view");
  assert.deepEqual(view([pair("a")]).action, { type: "browser-view", id: "a" });
  assert.equal(view([pair("a")]).disabled, false);
  assert.equal(view([pair("a")]).actionId, "ledger.drawer-open.copy-browser-view-url");
  for (const [pairs, hint] of [
    [[pair("a"), pair("b")], "One request at a time"],
    [[pair("a", { StatusCode: 0 })], "No response yet"],
    [[pair("a", { StatusCode: 101 })], "Not for a WebSocket upgrade"],
  ]) {
    assert.equal(view(pairs).disabled, true);
    assert.equal(view(pairs).hint, hint);
  }
});

test("the browser view shortcut says why the menu disables it", () => {
  const menu = menuFor([pair("a", { StatusCode: 0 })], context());
  assert.deepEqual(menuAction(menu, "ledger.drawer-open.copy-browser-view-url"), {
    action: { type: "browser-view", id: "a" },
    disabled: true,
    hint: "No response yet",
  });
});

test("Add to Drawing takes one pair and lists New drawing and every drawing, the open one with the global action's keys", () => {
  const drawings = { items: [{ id: "drawing-1", name: "Drawing 1" }, { id: "drawing-2", name: "Flow" }], openId: "drawing-2" };
  const one = menuFor([pair(1)], context({ drawings }));
  const item = one.find((i) => i?.id === "drawing");
  assert.equal(item.disabled, undefined);
  assert.deepEqual(
    item.sub.map((i) => (i === "sep" ? "sep" : i.label)),
    ["New drawing", "sep", "Drawing 1", "Flow"],
  );
  assert.deepEqual(item.sub[0].action, { type: "add-to-drawing", id: 1, target: "new" });
  assert.deepEqual(item.sub[2].action, { type: "add-to-drawing", id: 1, target: "drawing-1" });
  assert.equal(item.sub[2].actionId, undefined);
  assert.equal(item.sub[3].actionId, "global.add-to-drawing");
  assert.equal(item.sub[3].count, "open");
  const two = menuFor([pair(1), pair(2)], context({ drawings })).find((i) => i?.id === "drawing");
  assert.equal(two.disabled, true);
  assert.equal(two.hint, "One request at a time");
});

test("Send to CyberChef takes one pair into a new recipe on click or any recipe from its submenu, and only where the app has CyberChef", () => {
  const recipes = { items: [{ id: "recipe-1", name: "Recipe 1" }], openId: "recipe-1" };
  const item = menuFor([pair(1)], context({ recipes, chef: true })).find((i) => i?.id === "chef");
  assert.deepEqual(item.action, { type: "send-to-chef", id: 1, target: "new" });
  assert.deepEqual(item.sub[0].action, { type: "send-to-chef", id: 1, target: "new" });
  assert.equal(item.sub[0].label, "New recipe");
  assert.deepEqual(item.sub[2].action, { type: "send-to-chef", id: 1, target: "recipe-1" });
  assert.equal(menuFor([pair(1), pair(2)], context({ recipes, chef: true })).find((i) => i?.id === "chef").disabled, true);
  assert.equal(menuFor([pair(1)], context({ recipes, chef: false })).find((i) => i?.id === "chef"), undefined);
});

test("Send to Launchpad sends to a new launchpad on its own and keeps its submenu", () => {
  for (const pairs of [[pair("a")], [pair("a"), pair("b")]]) {
    const launchpad = item(menuFor(pairs, context()), "launchpad");
    assert.deepEqual(launchpad.action, { type: "new-launchpad" });
    assert.deepEqual(item(launchpad.sub, "lp-new").action, launchpad.action);
    assert.ok(ids(launchpad.sub).includes("lp-add"));
  }
});
