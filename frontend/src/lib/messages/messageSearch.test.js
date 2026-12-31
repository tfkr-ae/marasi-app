import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createMessageSearch, readMatches, SEARCH_CAP, searchStatus } from "./messageSearch.js";
import { createWebSocketApi, WEBSOCKET_PAYLOAD_PREFIX } from "../../stores/webSocketApi.js";
import { createStreamedPairApi } from "../../stores/streamedPairApi.js";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a search reads every page, and says when the index is catching up", async () => {
  const pages = {
    undefined: { items: [{ id: 1 }, { id: 2 }], next_cursor: "c2", index: { complete: true } },
    c2: { items: [{ id: 3 }], next_cursor: null, index: { complete: false } },
  };
  const found = await readMatches(async (cursor) => pages[cursor]);
  assert.deepEqual(found, { items: [{ id: 1 }, { id: 2 }, { id: 3 }], complete: false, capped: false });
});

test("a search stops at the cap and says there are more", async () => {
  const page = { items: Array.from({ length: 500 }, (_, i) => ({ id: i })), next_cursor: "more", index: { complete: true } };
  const found = await readMatches(async () => page);
  assert.equal(found.items.length, SEARCH_CAP);
  assert.equal(found.capped, true);
});

test("typing runs one search once it settles, and a later one supersedes it", async () => {
  const asked = [];
  const search = createMessageSearch(
    async (text) => {
      asked.push(text);
      return { items: [{ ID: text }], complete: true, capped: false };
    },
    { delay: 5 },
  );
  search.set("to");
  search.set("tok");
  search.set("token ");
  assert.equal(get(search).text, "token ");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(asked, ["token"]);
  assert.deepEqual(get(search).items, [{ ID: "token" }]);
  assert.equal(searchStatus(get(search)), "1 match");
});

test("Marasi's query error shows with its position, and clearing empties the search", async () => {
  const search = createMessageSearch(async () => {
    throw Object.assign(new Error("bad"), { code: "invalid_query", body: { message: "unknown field \"nope\"", position: 1 } });
  });
  search.set("nope = 1", { now: true });
  await settle();
  assert.equal(searchStatus(get(search)), 'unknown field "nope" (at 1)');
  search.clear();
  assert.deepEqual(get(search).items, []);
  assert.equal(searchStatus(get(search)), "");
});

test("a stale answer never replaces a newer search's matches", async () => {
  const answers = {};
  const search = createMessageSearch((text) => new Promise((resolve) => (answers[text] = resolve)));
  search.set("first", { now: true });
  search.set("second", { now: true });
  answers.second({ items: [{ ID: "b" }], complete: true, capped: false });
  await settle();
  answers.first({ items: [{ ID: "a" }], complete: true, capped: false });
  await settle();
  assert.deepEqual(get(search).items, [{ ID: "b" }]);
  assert.equal(get(search).ran, "second");
});

test("the WebSocket search asks the connection's message list with q and payload_prefix, oldest first", async () => {
  const asked = [];
  const client = {
    async get(path, params) {
      asked.push([path, params]);
      if (path === "/traffic/r1/websocket") return { id: "c1" };
      return {
        items: [
          { id: "m2", connection_id: "c1", direction: "server", opcode: 1, payload: "Yg==", payload_size: 1048576, payload_truncated: true },
          { id: "m1", connection_id: "c1", direction: "client", opcode: 1, payload: "YQ==", payload_size: 1, payload_truncated: false },
        ],
        next_cursor: null,
        index: { complete: true },
      };
    },
  };
  const found = await createWebSocketApi(client).SearchWebSocketMessages("r1", '"token"');
  assert.deepEqual(asked[1], ["/websocket/c1/message", { limit: 500, payload_prefix: WEBSOCKET_PAYLOAD_PREFIX, q: '"token"' }]);
  assert.deepEqual(found.items.map((m) => m.ID), ["m1", "m2"]);
  assert.equal(found.items[0].PayloadTruncated, false);
  assert.equal(found.items[0].PayloadSize, 1);
  assert.equal(found.items[1].PayloadTruncated, true);
  assert.equal(found.items[1].PayloadSize, 1048576);
  assert.equal(found.items[1].ConnectionID, "c1");
  assert.equal(found.complete, true);
});

test("the stream search asks the pair's message list with q", async () => {
  const asked = [];
  const client = {
    async get(path, params) {
      asked.push([path, params]);
      return { items: [{ id: "s1", direction: "response", framing: "grpc" }], next_cursor: null, index: { complete: false } };
    },
  };
  const found = await createStreamedPairApi(client).search("p1", 'direction = "response"');
  assert.deepEqual(asked, [["/stream/p1/message", { limit: 500, q: 'direction = "response"' }]]);
  assert.equal(found.items[0].ID, "s1");
  assert.equal(found.complete, false);
  assert.equal(searchStatus({ text: "x", ran: "x", items: found.items, complete: false, capped: false }), "1 match · index catching up");
});

test("debounce keeps a trailing space in state.text while searching the trimmed query", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const asked = [];
  const search = createMessageSearch(
    async (q) => {
      asked.push(q);
      return { items: [{ ID: q }], complete: true, capped: false };
    },
    { delay: 300 },
  );
  search.set("foo ");
  t.mock.timers.tick(300);
  await Promise.resolve();
  assert.deepEqual(asked, ["foo"]);
  assert.equal(get(search).text, "foo ");
  assert.equal(get(search).ran, "foo");
});

test("a live refresh during a newer search never brings back the previous query", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const asked = [];
  const resolvers = {};
  const search = createMessageSearch(
    (q) => {
      asked.push(q);
      return new Promise((resolve) => (resolvers[asked.length] = resolve));
    },
    { delay: 100, refreshDelay: 500 },
  );

  search.set("a", { now: true });
  resolvers[1]({ items: [{ ID: "1" }], complete: true, capped: false });
  await Promise.resolve();

  search.set("b", { now: true });
  // Live message arrives while "b" is in flight.
  search.refresh();
  resolvers[2]({ items: [{ ID: "2" }], complete: true, capped: false });
  await Promise.resolve();

  t.mock.timers.tick(500);
  assert.deepEqual(asked, ["a", "b", "b"]);
  assert.equal(get(search).text, "b");
  resolvers[3]({ items: [{ ID: "2" }, { ID: "3" }], complete: true, capped: false });
  await Promise.resolve();
  assert.equal(get(search).ran, "b");
});
