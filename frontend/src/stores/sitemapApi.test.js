// The sitemap's api over the service client: POST /traffic/sitemap/levels
// mapped to what createSitemapStore reads, enforcing a query selection's
// as_of and matching mode's counts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeServiceClient as fakeClient } from "./fakeServiceClient.js";
import { createSitemapApi } from "./sitemapApi.js";

const child = (name, extra = {}) => ({
  name,
  segment: name.split("/").pop(),
  pairs: 10,
  errors: 1,
  has_children: true,
  matching: null,
  matching_errors: null,
  ...extra,
});

function setup(levels) {
  const client = fakeClient({
    "POST /traffic/sitemap/levels": levels,
  });
  return { client, api: createSitemapApi(client) };
}

test("listSitemapLevels reads all traffic's levels in the store's shape", async () => {
  const { api, client } = setup({
    levels: [
      { node: "", items: [child("https://a.test", { matching: 4 })], next_cursor: "c1", missing: false },
      { node: "https://gone.test", items: [], next_cursor: null, missing: true },
    ],
    sitemap: { complete: false },
  });
  const result = await api.listSitemapLevels({
    Nodes: ["", "https://gone.test"],
    Cursors: {},
    Limit: 50,
    Query: "method = \"GET\"",
    AsOf: "0190",
    Matching: false,
    Exclusion: ["Text/CSS"],
  });
  assert.deepEqual(client.calls.at(-1).body, {
    nodes: ["", "https://gone.test"],
    scope: "all",
    exclusion: ["text/css"],
    selection: { query: 'method = "GET"', exclusion: ["text/css"], as_of: "0190" },
    limit: 50,
  });
  assert.deepEqual(result, {
    Levels: [
      {
        Node: "",
        Children: [{ Name: "https://a.test", Segment: "https://a.test".split("/").pop(), Pairs: 10, Errors: 1, HasChildren: true, Matching: 4, InScope: true }],
        NextCursor: "c1",
        Missing: false,
      },
      { Node: "https://gone.test", Children: [], NextCursor: null, Missing: true },
    ],
    Complete: false,
    QueryError: null,
  });
});

test("no query sends no selection, and cursors pass through", async () => {
  const { api, client } = setup({ levels: [{ node: "", items: [], next_cursor: null, missing: false }], sitemap: { complete: true } });
  await api.listSitemapLevels({ Nodes: [""], Cursors: { "": "c9" }, Limit: 500, Query: "", AsOf: "", Matching: false, Exclusion: ["image/*"] });
  assert.deepEqual(client.calls.at(-1).body, { nodes: [""], scope: "all", exclusion: ["image/*"], cursors: { "": "c9" }, limit: 500 });
});

test("hidden sources go with the all-traffic counts and with the query's selection", async () => {
  const { api, client } = setup({ levels: [], sitemap: { complete: true } });
  await api.listSitemapLevels({ Nodes: [""], Cursors: {}, Limit: 50, Query: "note:*", AsOf: "0190", Matching: false, Exclusion: [], Sources: ["armory", "rig"] });
  assert.deepEqual(client.calls.at(-1).body, {
    nodes: [""],
    scope: "all",
    exclusion: [],
    source_exclusion: ["armory", "rig"],
    selection: { query: "note:*", exclusion: [], source_exclusion: ["armory", "rig"], as_of: "0190" },
    limit: 50,
  });
});

test("matching mode counts only the matches", async () => {
  const { api, client } = setup({
    levels: [{ node: "", items: [child("https://a.test", { matching: 3, matching_errors: 0 })], next_cursor: null, missing: false }],
    sitemap: { complete: true },
  });
  const result = await api.listSitemapLevels({ Nodes: [""], Cursors: {}, Limit: 10, Query: "x", AsOf: "0190", Matching: true, Exclusion: [] });
  assert.equal(client.calls.at(-1).body.scope, "matching");
  const [only] = result.Levels[0].Children;
  assert.equal(only.Pairs, 3);
  assert.equal(only.Errors, 0);
  assert.equal(only.Matching, null);
});

test("a query without its results' as_of is refused before reading", async () => {
  const { api, client } = setup({});
  await assert.rejects(
    api.listSitemapLevels({ Nodes: [""], Cursors: {}, Limit: 10, Query: "x", AsOf: "", Matching: false, Exclusion: [] }),
    /as_of/,
  );
  assert.equal(client.calls.length, 0);
});

test("an invalid query comes back as data", async () => {
  const { api } = setup({ status: 400, body: { error: "invalid_query", message: "bad", position: 2 } });
  const result = await api.listSitemapLevels({ Nodes: [""], Cursors: {}, Limit: 10, Query: "(", AsOf: "0190", Matching: false, Exclusion: [] });
  assert.deepEqual(result.QueryError, { Message: "bad", Position: 2 });
});

test("in_scope maps onto each child and defaults to true when an older service omits it", async () => {
  const { api } = setup({
    levels: [
      {
        node: "",
        items: [
          child("https://in.test", { in_scope: true }),
          child("https://out.test", { in_scope: false }),
          child("https://legacy.test"),
        ],
        next_cursor: null,
        missing: false,
      },
    ],
    sitemap: { complete: true },
  });
  const result = await api.listSitemapLevels({ Nodes: [""], Cursors: {}, Limit: 10, Query: "", AsOf: "", Matching: false, Exclusion: [] });
  assert.deepEqual(
    result.Levels[0].Children.map((c) => [c.Name, c.InScope]),
    [
      ["https://in.test", true],
      ["https://out.test", false],
      ["https://legacy.test", true],
    ],
  );
});

test("matching mode keeps each child's in_scope status and defaults omitted values to true", async () => {
  const { api } = setup({
    levels: [
      {
        node: "",
        items: [
          child("https://out.test", { matching: 2, matching_errors: 0, in_scope: false }),
          child("https://legacy.test", { matching: 1, matching_errors: 0 }),
        ],
        next_cursor: null,
        missing: false,
      },
    ],
    sitemap: { complete: true },
  });
  const result = await api.listSitemapLevels({ Nodes: [""], Cursors: {}, Limit: 10, Query: "note:*", AsOf: "0190", Matching: true, Exclusion: [] });
  assert.deepEqual(
    result.Levels[0].Children.map((c) => [c.Name, c.InScope]),
    [
      ["https://out.test", false],
      ["https://legacy.test", true],
    ],
  );
});
