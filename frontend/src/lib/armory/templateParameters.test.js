import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeTemplate,
  buildAddChanges,
  buildClearChanges,
  buildSplitGroups,
  buildToggleChanges,
  filterParameterCategories,
  parsePositions,
} from "./templateParameters.js";

function applyRawChanges(text, changes) {
  const sorted = [...changes].sort((a, b) => b.from - a.from || (b.to ?? b.from) - (a.to ?? a.from));
  let out = text;
  for (const c of sorted) {
    const to = c.to ?? c.from;
    out = out.slice(0, c.from) + (c.insert ?? "") + out.slice(to);
  }
  return out;
}

test("parsePositions numbers @@...@@ markers 0-based with chains, escapes, and empty fallbacks", () => {
  const doc = "GET /users/@@42@@?q=@@a\\@b\\\\c@@.urlencode()&empty=@@@@ HTTP/1.1";
  const positions = parsePositions(doc);

  assert.equal(positions.length, 3);
  assert.deepEqual(
    positions.map(({ index, kind, fallback, rawFallback, chain }) => ({
      index,
      kind,
      fallback,
      rawFallback,
      chain,
    })),
    [
      { index: 0, kind: "marker", fallback: "42", rawFallback: "42", chain: "" },
      { index: 1, kind: "marker", fallback: "a@b\\c", rawFallback: "a\\@b\\\\c", chain: ".urlencode()" },
      { index: 2, kind: "marker", fallback: "", rawFallback: "", chain: "" },
    ],
  );
  assert.equal(doc.slice(positions[0].from, positions[0].to), "@@42@@");
  assert.equal(doc.slice(positions[0].innerFrom, positions[0].innerTo), "42");
  assert.equal(doc.slice(positions[1].from, positions[1].to), "@@a\\@b\\\\c@@.urlencode()");
  assert.equal(doc.slice(positions[1].innerFrom, positions[1].innerTo), "a\\@b\\\\c");
  assert.equal(doc.slice(positions[2].from, positions[2].to), "@@@@");
  assert.equal(doc.slice(positions[2].innerFrom, positions[2].innerTo), "");
});

test("parsePositions ignores escaped \\@@ and unclosed markers and reads explicit {{.Payload}} actions", () => {
  const doc = 'GET /a?x=\\@@literal&y={{.Payload 0 "alpha"}}&z={{.Payload 2 "gamma" | upper}}&bad=@@open HTTP/1.1';
  const positions = parsePositions(doc);

  assert.equal(positions.length, 2);
  assert.deepEqual(
    positions.map(({ index, kind, fallback }) => ({ index, kind, fallback })),
    [
      { index: 0, kind: "action", fallback: "alpha" },
      { index: 2, kind: "action", fallback: "gamma" },
    ],
  );
  assert.equal(doc.slice(positions[0].from, positions[0].to), '{{.Payload 0 "alpha"}}');
  assert.equal(doc.slice(positions[1].from, positions[1].to), '{{.Payload 2 "gamma" | upper}}');
});

test("analyzeTemplate detects request-line path, query, cookies, and non-structural headers only", () => {
  const doc = [
    "GET /api/v1/users/42?role=member&debug=&flag HTTP/1.1",
    "Host: app.example",
    "Content-Length: 0",
    "Content-Type: text/plain",
    "Connection: keep-alive",
    "Transfer-Encoding: identity",
    "Accept-Encoding: gzip",
    "Keep-Alive: timeout=5",
    "Upgrade: h2c",
    "TE: trailers",
    "Trailer: Expires",
    "Cookie: session_id=abc123; theme=dark; empty=",
    "X-Api-Key: secret-token",
    "Authorization: Bearer tok",
    "",
    "",
  ].join("\r\n");

  const result = analyzeTemplate(doc);
  const byId = Object.fromEntries(result.categories.map((c) => [c.id, c.items]));

  assert.deepEqual(
    byId["path"].map((p) => [p.name, doc.slice(p.rawFrom, p.rawTo)]),
    [
      ["/api", "api"],
      ["/v1", "v1"],
      ["/users", "users"],
      ["/42", "42"],
    ],
  );
  assert.deepEqual(
    byId["query-values"].map((p) => [p.name, doc.slice(p.rawFrom, p.rawTo)]),
    [
      ["role", "member"],
      ["debug", ""],
    ],
  );
  assert.deepEqual(
    byId["query-keys"].map((p) => [p.name, doc.slice(p.rawFrom, p.rawTo)]),
    [
      ["role", "role"],
      ["debug", "debug"],
      ["flag", "flag"],
    ],
  );
  assert.deepEqual(
    byId["cookie-values"].map((p) => [p.name, doc.slice(p.rawFrom, p.rawTo)]),
    [
      ["session_id", "abc123"],
      ["theme", "dark"],
      ["empty", ""],
    ],
  );
  assert.deepEqual(
    byId["header-values"].map((p) => [p.name, doc.slice(p.rawFrom, p.rawTo)]),
    [
      ["X-Api-Key", "secret-token"],
      ["Authorization", "Bearer tok"],
    ],
  );
  assert.equal(result.bodyFormat, null);
});

test("analyzeTemplate skips scheme and authority in absolute-form URIs and skips HTTP/2 pseudo-headers", () => {
  const abs = "GET https://shop.example:8443/orders/99?page=1 HTTP/1.1\r\nHost: shop.example\r\n\r\n";
  const absCats = Object.fromEntries(analyzeTemplate(abs).categories.map((c) => [c.id, c.items]));
  assert.deepEqual(
    absCats["path"].map((p) => p.value),
    ["orders", "99"],
  );

  const h2 = "GET /items HTTP/2\r\n:authority: api.example\r\n:scheme: https\r\nx-trace: 123\r\n\r\n";
  const h2Cats = Object.fromEntries(analyzeTemplate(h2).categories.map((c) => [c.id, c.items]));
  assert.deepEqual(
    h2Cats["header-values"].map((p) => p.name),
    ["x-trace"],
  );
});

test("analyzeTemplate labels active payload positions with detected locations and falls back to line N", () => {
  const doc = [
    "POST /users/@@42@@?debug=@@@@ HTTP/1.1",
    "Host: app.example",
    "Cookie: sid=@@tok@@",
    "",
    "hello @@world@@",
  ].join("\r\n");

  const result = analyzeTemplate(doc);
  assert.deepEqual(
    result.positions.map(({ index, location, fallback }) => ({ index, location, fallback })),
    [
      { index: 0, location: "path: /42", fallback: "42" },
      { index: 1, location: "query: debug", fallback: "" },
      { index: 2, location: "cookie: sid", fallback: "tok" },
      { index: 3, location: "line 5", fallback: "world" },
    ],
  );
  const debugParam = result.params.find((p) => p.category === "query-values" && p.name === "debug");
  assert.equal(debugParam.marked, true);
  assert.equal(debugParam.positionIndex, 1);
  assert.equal(doc.slice(debugParam.from, debugParam.to), "@@@@");
});

test("analyzeTemplate detects form-urlencoded body values and keys including empty values", () => {
  const doc = [
    "POST /login HTTP/1.1",
    "Host: app.example",
    "Content-Type: application/x-www-form-urlencoded",
    "",
    "user=alice&otp=&remember",
  ].join("\r\n");

  const result = analyzeTemplate(doc);
  assert.equal(result.bodyFormat, "form");
  const byId = Object.fromEntries(result.categories.map((c) => [c.id, c.items]));
  assert.deepEqual(
    byId["form-values"].map((p) => [p.name, doc.slice(p.rawFrom, p.rawTo)]),
    [
      ["user", "alice"],
      ["otp", ""],
    ],
  );
  assert.deepEqual(
    byId["form-keys"].map((p) => [p.name, doc.slice(p.rawFrom, p.rawTo)]),
    [
      ["user", "user"],
      ["otp", "otp"],
      ["remember", "remember"],
    ],
  );
});

test("analyzeTemplate detects JSON and NDJSON leaf values and keys, preserving quotes and existing markers", () => {
  const jsonDoc = [
    "POST /api/order HTTP/1.1",
    "Host: shop.example",
    "Content-Type: application/json",
    "",
    '{"role": "member", "id": 42, "active": true, "meta": null, "coupon": "", "items": [{"sku": "A1"}], "slot": @@@@, "act": {{.Payload 1 "99"}}}',
  ].join("\r\n");

  const result = analyzeTemplate(jsonDoc);
  assert.equal(result.bodyFormat, "json");
  const byId = Object.fromEntries(result.categories.map((c) => [c.id, c.items]));

  assert.deepEqual(
    byId["json-values"].map((p) => [p.name, p.marked, jsonDoc.slice(p.rawFrom, p.rawTo)]),
    [
      ["role", false, "member"],
      ["id", false, "42"],
      ["active", false, "true"],
      ["meta", false, "null"],
      ["coupon", false, ""],
      ["items[0].sku", false, "A1"],
      ["slot", true, ""],
      ["act", true, '{{.Payload 1 "99"}}'],
    ],
  );
  assert.deepEqual(
    byId["json-keys"].map((p) => p.name),
    ["role", "id", "active", "meta", "coupon", "items", "items[0].sku", "slot", "act"],
  );
  assert.deepEqual(
    result.positions.map((p) => [p.index, p.location]),
    [
      [0, "json: slot"],
      [1, "json: act"],
    ],
  );

  const ndjsonDoc = [
    "POST /events HTTP/1.1",
    "Host: logs.example",
    "Content-Type: application/x-ndjson",
    "",
    '{"ev":"click","n":1}',
    '{"ev":"view","n":2}',
  ].join("\n");
  const ndRes = analyzeTemplate(ndjsonDoc);
  assert.equal(ndRes.bodyFormat, "ndjson");
  assert.deepEqual(
    ndRes.categories.find((c) => c.id === "json-values").items.map((p) => [p.name, p.value]),
    [
      ["ev", "click"],
      ["n", "1"],
      ["ev", "view"],
      ["n", "2"],
    ],
  );
});

test("analyzeTemplate detects multipart text fields while skipping file upload parts", () => {
  const doc = [
    "POST /upload HTTP/1.1",
    "Host: app.example",
    'Content-Type: multipart/form-data; boundary="----FormBound"',
    "",
    "------FormBound",
    'Content-Disposition: form-data; name="title"',
    "",
    "Quarterly Report",
    "------FormBound",
    'Content-Disposition: form-data; name="notes"',
    "",
    "",
    "------FormBound",
    'Content-Disposition: form-data; name="avatar"; filename="pic.png"',
    "Content-Type: image/png",
    "",
    "PNGDATA",
    "------FormBound",
    "Content-Disposition: form-data; name=\"doc\"; filename*=UTF-8''spec.pdf",
    "",
    "PDFDATA",
    "------FormBound--",
    "",
  ].join("\r\n");

  const result = analyzeTemplate(doc);
  assert.equal(result.bodyFormat, "multipart");
  const items = result.categories.find((c) => c.id === "multipart-values").items;
  assert.deepEqual(
    items.map((p) => [p.name, doc.slice(p.rawFrom, p.rawTo)]),
    [
      ["title", "Quarterly Report"],
      ["notes", ""],
    ],
  );
});

test("analyzeTemplate detects XML element text values and non-xmlns attributes", () => {
  const doc = [
    "POST /soap HTTP/1.1",
    "Host: soap.example",
    "Content-Type: application/xml",
    "",
    '<?xml version="1.0"?>',
    '<order xmlns="urn:orders" xmlns:x="urn:x" id="101" currency=\'USD\'>',
    "  <!-- comment -->",
    "  <customer>Alice</customer>",
    "  <coupon></coupon>",
    "</order>",
  ].join("\n");

  const result = analyzeTemplate(doc);
  assert.equal(result.bodyFormat, "xml");
  const byId = Object.fromEntries(result.categories.map((c) => [c.id, c.items]));
  assert.deepEqual(
    byId["xml-values"].map((p) => [p.name, doc.slice(p.rawFrom, p.rawTo)]),
    [
      ["customer", "Alice"],
      ["coupon", ""],
    ],
  );
  assert.deepEqual(
    byId["xml-attrs"].map((p) => [p.name, doc.slice(p.rawFrom, p.rawTo)]),
    [
      ["order@id", "101"],
      ["order@currency", "USD"],
    ],
  );
});

test("analyzeTemplate detects named and protoscope protobuf values on gRPC/Connect templates", () => {
  const named = [
    "POST /acme.Users/GetUser HTTP/2",
    ":authority: grpc.example",
    "content-type: application/grpc",
    "",
    "--- message ---",
    'user_id: "alice"',
    "limit: 25",
    "include_deleted: false",
    "role: ADMIN_USER",
    "# comment line",
  ].join("\n");

  const namedRes = analyzeTemplate(named, "grpc");
  assert.equal(namedRes.bodyFormat, "protobuf");
  assert.deepEqual(
    namedRes.categories.find((c) => c.id === "proto-values").items.map((p) => [p.name, named.slice(p.rawFrom, p.rawTo)]),
    [
      ["user_id", "alice"],
      ["limit", "25"],
      ["include_deleted", "false"],
      ["role", "ADMIN_USER"],
    ],
  );

  const protoscope = [
    "POST /acme.Users/GetUser HTTP/2",
    ":authority: grpc.example",
    "content-type: application/grpc-web",
    "",
    "--- message ---",
    "1:VARINT 42",
    '2:LEN {"server"}',
    '3: {""}',
    "4: { 1: 5 }",
  ].join("\n");

  const protoRes = analyzeTemplate(protoscope, "grpc-web");
  assert.equal(protoRes.bodyFormat, "protobuf");
  assert.deepEqual(
    protoRes.categories.find((c) => c.id === "proto-values").items.map((p) => [p.name, protoscope.slice(p.rawFrom, p.rawTo)]),
    [
      ["1", "42"],
      ["2", "server"],
      ["3", ""],
      ["4.1", "5"],
    ],
  );

  const connectJson = [
    "POST /acme.Users/GetUser HTTP/2",
    ":authority: api.example",
    "content-type: application/connect+json",
    "",
    "--- message ---",
    '{"userId":"bob","count":3}',
  ].join("\n");

  const connectRes = analyzeTemplate(connectJson, "connect");
  assert.equal(connectRes.bodyFormat, "json");
  assert.deepEqual(
    connectRes.categories.find((c) => c.id === "json-values").items.map((p) => [p.name, connectJson.slice(p.rawFrom, p.rawTo)]),
    [
      ["userId", "bob"],
      ["count", "3"],
    ],
  );
});

test("buildSplitGroups includes only present categories with Values|Keys and Values|Attrs tabs", () => {
  const doc = [
    "POST /api/orders?a=1 HTTP/1.1",
    "Host: shop.example",
    "Cookie: sid=xyz",
    "Content-Type: application/xml",
    "",
    '<order id="1"><total>99</total></order>',
  ].join("\r\n");

  const groups = buildSplitGroups(analyzeTemplate(doc).categories);
  assert.deepEqual(
    groups.map((g) => ({
      id: g.id,
      label: g.label,
      primary: g.primary.id,
      secondary: g.secondary?.id ?? null,
      primaryTab: g.primaryTab,
      secondaryTab: g.secondaryTab,
    })),
    [
      { id: "query", label: "Query", primary: "query-values", secondary: "query-keys", primaryTab: "Values", secondaryTab: "Keys" },
      { id: "cookies", label: "Cookies", primary: "cookie-values", secondary: null, primaryTab: "Values", secondaryTab: "Keys" },
      { id: "xml", label: "XML", primary: "xml-values", secondary: "xml-attrs", primaryTab: "Values", secondaryTab: "Attrs" },
      { id: "path", label: "Path", primary: "path", secondary: null, primaryTab: "Values", secondaryTab: "Keys" },
    ],
  );
});

test("buildAddChanges additively wraps strings inside quotes, primitives bare, and empty values as @@@@", () => {
  const doc = [
    'POST /api?keep=@@1@@&empty= HTTP/1.1',
    "Host: shop.example",
    "Cookie: sid=abc; pref=dark",
    "Content-Type: application/json",
    "",
    '{"role":"member","id":42,"coupon":"","act":{{.Payload 1 "9"}}}',
  ].join("\r\n");

  const analysis = analyzeTemplate(doc);
  const allValues = analysis.categories.filter((c) => c.isValue).flatMap((c) => c.items);
  const after = applyRawChanges(doc, buildAddChanges(doc, allValues));

  assert.equal(
    after,
    [
      "POST /api?keep=@@1@@&empty=@@@@ HTTP/1.1",
      "Host: shop.example",
      "Cookie: sid=@@abc@@; pref=@@dark@@",
      "Content-Type: application/json",
      "",
      '{"role":"@@member@@","id":@@42@@,"coupon":"@@@@","act":{{.Payload 1 "9"}}}',
    ].join("\r\n"),
  );
});

test("buildToggleChanges toggles a single cookie on and off and unwraps chained markers while leaving actions alone", () => {
  const doc = [
    "GET /x HTTP/1.1",
    "Host: app.example",
    'Cookie: sid=abc; tok=@@a\\@b@@.urlencode(); act={{.Payload 1 "z"}}',
    "",
    "",
  ].join("\r\n");

  const cookies = analyzeTemplate(doc).categories.find((c) => c.id === "cookie-values").items;
  const sid = cookies.find((c) => c.name === "sid");
  const tok = cookies.find((c) => c.name === "tok");
  const act = cookies.find((c) => c.name === "act");

  const markedSid = applyRawChanges(doc, buildToggleChanges(doc, sid));
  assert.ok(markedSid.includes("Cookie: sid=@@abc@@; tok=@@a\\@b@@.urlencode();"));

  const unmarkedTok = applyRawChanges(doc, buildToggleChanges(doc, tok));
  assert.ok(unmarkedTok.includes('Cookie: sid=abc; tok=a\\@b; act={{.Payload 1 "z"}}'));

  assert.deepEqual(buildToggleChanges(doc, act), []);
});

test("buildClearChanges strips all @@...@@ markers back to fallbacks while preserving {{.Payload}} actions", () => {
  const doc = [
    'POST /users/@@42@@?debug=@@@@ HTTP/1.1',
    "Host: app.example",
    "",
    '{"user":"@@admin@@.base64()","slot":{{.Payload 2 "x"}}}',
  ].join("\r\n");

  const cleared = applyRawChanges(doc, buildClearChanges(doc));
  assert.equal(
    cleared,
    [
      "POST /users/42?debug= HTTP/1.1",
      "Host: app.example",
      "",
      '{"user":"admin","slot":{{.Payload 2 "x"}}}',
    ].join("\r\n"),
  );
});

test("filterParameterCategories matches category label, parameter name, or value case-insensitively", () => {
  const doc = [
    "POST /api/orders?sort=desc&limit=25 HTTP/1.1",
    "Host: shop.example",
    "Cookie: session_id=abc123; theme=dark",
    "Content-Type: application/json",
    "",
    '{"role":"member","customer":{"id":42}}',
  ].join("\r\n");

  const { categories } = analyzeTemplate(doc);

  // Blank or whitespace query returns all categories intact.
  assert.deepEqual(
    filterParameterCategories(categories, "   ").map((c) => c.id),
    categories.map((c) => c.id),
  );

  // Matching by category label ("cookie") keeps all cookie items and drops non-cookie categories.
  const byCat = filterParameterCategories(categories, "COOKIE");
  assert.deepEqual(
    byCat.map((c) => [c.id, c.items.map((i) => i.name)]),
    [["cookie-values", ["session_id", "theme"]]],
  );

  // Matching by parameter name ("id") finds session_id cookie and customer.id JSON key/value.
  const byName = filterParameterCategories(categories, " id ");
  assert.deepEqual(
    byName.map((c) => [c.id, c.items.map((i) => i.name)]),
    [
      ["cookie-values", ["session_id"]],
      ["json-values", ["customer.id"]],
      ["json-keys", ["customer.id"]],
    ],
  );

  // Matching by parameter value ("member") finds only the JSON role value.
  const byVal = filterParameterCategories(categories, "member");
  assert.deepEqual(
    byVal.map((c) => [c.id, c.items.map((i) => [i.name, i.value])]),
    [["json-values", [["role", "member"]]]],
  );

  // Unmatched query returns empty list without mutating original categories.
  assert.deepEqual(filterParameterCategories(categories, "nonexistent-xyz"), []);
  assert.equal(categories.find((c) => c.id === "cookie-values").items.length, 2);
});
