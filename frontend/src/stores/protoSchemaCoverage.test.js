// Settings → Protobuf Schemas, coverage: which gRPC methods in the Ledger
// read by field name, from GET /traffic/count/by-path and the schemas, over
// a fake service client with the connection generations a switch bumps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { createProtoSchemaApi } from "./protoSchemaApi.js";
import { createProtoSchemaStore } from "./createProtoSchemaStore.js";

const method = (name, path) => ({ name, path, input: "x.In", output: "x.Out" });
const schema = (name, paths) => ({
  name,
  source: "proto",
  method_count: paths.length,
  added_at: "2026-12-05T08:00:00Z",
  services: [
    {
      name: "svc",
      methods: paths.map((path) => method(path.split("/").pop(), path)),
    },
  ],
  messages: [],
});
const chat = schema("chat", ["/chat.v1.ChatService/Send", "/chat.v1.ChatService/Subscribe"]);
const health = schema("health", ["/grpc.health.v1.Health/Check"]);

const item = (origin, path, count) => ({ origin, path, count });
const counted = (items) => ({
  items,
  as_of: items.length ? "2026-12-05T10:00:00Z" : null,
  index: { complete: true },
});

const FRAMING_QUERY = 'request_framing = "grpc" OR request_framing = "grpc-web" OR request_framing = "connect"';

// The fake client with bind(), the schemas as routes, and the by-path counts.
function setup({ schemas = [chat], items = [], byPath, exclusion = ["image/png", "font/woff2"] } = {}) {
  const routes = {
    "GET /proto/schema": {
      items: schemas.map(({ name, source, method_count, added_at }) => ({
        name,
        source,
        method_count,
        added_at,
      })),
    },
    "GET /traffic/count/by-path": byPath ?? (() => counted(items)),
  };
  for (const s of schemas) routes[`GET /proto/schema/${encodeURIComponent(s.name)}`] = s;
  const client = fakeServiceClient(routes);
  let generation = 0;
  client.bind = () => {
    const bound = generation;
    return { ...client, live: () => bound === generation };
  };
  const api = createProtoSchemaApi(client, {
    exclusion: { effective: async () => exclusion },
  });
  const store = createProtoSchemaStore(api, { recountDelayMs: 20 });
  return {
    client,
    routes,
    store,
    switchConnection: () => generation++,
    counts: () => client.calls.filter((call) => call.path === "/traffic/count/by-path"),
    lists: () => client.calls.filter((call) => call.method === "GET" && call.path === "/proto/schema").length,
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("by-path items group into origin cards in Marasi's order, counts as calls", async () => {
  const { store } = setup({
    items: [
      item("http://127.0.0.1:50051", "/chat.v1.ChatService/Subscribe", 9),
      item("http://127.0.0.1:8080", "/chat.v1.ChatService/Send", 4),
      item("http://127.0.0.1:50051", "/chat.v1.ChatService/Send", 3),
    ],
  });
  await store.load();
  const { coverage, coverageStatus } = get(store);
  assert.equal(coverageStatus, "ready");
  assert.deepEqual(coverage.origins, [
    {
      origin: "http://127.0.0.1:50051",
      methods: [
        { path: "/chat.v1.ChatService/Subscribe", calls: 9, schema: "chat" },
        { path: "/chat.v1.ChatService/Send", calls: 3, schema: "chat" },
      ],
      missing: 0,
    },
    {
      origin: "http://127.0.0.1:8080",
      methods: [{ path: "/chat.v1.ChatService/Send", calls: 4, schema: "chat" }],
      missing: 0,
    },
  ]);
});

test("the by-path request sends the framing query and the Ledger's exclusion", async () => {
  const { store, counts } = setup({ exclusion: ["image/png", "font/woff2"] });
  await store.load();
  assert.deepEqual(
    counts().map(({ method, query }) => ({ method, query })),
    [
      {
        method: "GET",
        query: { q: FRAMING_QUERY, exclude: ["image/png", "font/woff2"] },
      },
    ],
  );
});

test("an empty exclusion sends no exclude", async () => {
  const { store, counts } = setup({ exclusion: [] });
  await store.load();
  assert.deepEqual(counts()[0].query, { q: FRAMING_QUERY });
});

test("a method matches only a schema method with exactly its path", async () => {
  const { store } = setup({
    items: [
      item("http://h:1", "/chat.v1.ChatService/Send", 1),
      item("http://h:1", "/web/chat.v1.ChatService/Send", 1),
      item("http://h:1", "/chat.v1.ChatService/Sen", 1),
      item("http://h:1", "/chat.v1.ChatService/Send/extra", 1),
    ],
  });
  await store.load();
  assert.deepEqual(
    get(store).coverage.origins[0].methods.map((m) => m.schema),
    ["chat", null, null, null],
  );
  assert.equal(get(store).coverage.origins[0].missing, 3);
});

test("reflection calls, empty paths and host-less origins are left out of the cards and the total", async () => {
  const { store } = setup({
    items: [
      item("http://h:1", "/grpc.reflection.v1.ServerReflection/ServerReflectionInfo", 5),
      item("http://h:1", "/grpc.reflection.v1alpha.ServerReflection/ServerReflectionInfo", 5),
      item("http://h:1", "", 4),
      item("http://", "/chat.v1.ChatService/Send", 3),
      item("http://h:1", "/chat.v1.ChatService/Send", 2),
      item("http://other", "/grpc.reflection.v1.ServerReflection/ServerReflectionInfo", 1),
    ],
  });
  await store.load();
  const { coverage } = get(store);
  assert.deepEqual(coverage.origins, [
    {
      origin: "http://h:1",
      methods: [{ path: "/chat.v1.ChatService/Send", calls: 2, schema: "chat" }],
      missing: 0,
    },
  ]);
  assert.equal(coverage.total, 1);
});

test("host and host:port are separate origins", async () => {
  const { store } = setup({
    items: [
      item("https://api.example", "/chat.v1.ChatService/Send", 2),
      item("https://api.example:8443", "/chat.v1.ChatService/Send", 1),
    ],
  });
  await store.load();
  assert.deepEqual(
    get(store).coverage.origins.map((card) => card.origin),
    ["https://api.example", "https://api.example:8443"],
  );
});

test("covered and total count the listed methods, and unused schemas match none", async () => {
  const unusedToo = schema("orders", ["/orders.v1.Orders/List"]);
  const { store } = setup({
    schemas: [chat, health, unusedToo],
    items: [
      item("http://h:1", "/chat.v1.ChatService/Send", 3),
      item("http://h:1", "/other.v1.Other/Do", 2),
      item("http://h:2", "/chat.v1.ChatService/Subscribe", 1),
    ],
  });
  await store.load();
  const { coverage, unusedSchemas } = get(store);
  assert.equal(coverage.covered, 2);
  assert.equal(coverage.total, 3);
  assert.deepEqual(unusedSchemas, ["health", "orders"]);
});

test("no gRPC traffic gives no cards and every schema unused", async () => {
  const { store } = setup({ schemas: [chat], items: [] });
  await store.load();
  const { coverage, coverageStatus, unusedSchemas } = get(store);
  assert.equal(coverageStatus, "ready");
  assert.deepEqual(coverage, { covered: 0, total: 0, origins: [] });
  assert.deepEqual(unusedSchemas, ["chat"]);
});

test("a Marasi without the by-path route keeps the schemas and turns coverage off", async () => {
  const { store } = setup({
    schemas: [chat, health],
    byPath: { status: 404, body: "404 page not found" },
  });
  await store.load();
  const state = get(store);
  assert.equal(state.status, "ready");
  assert.deepEqual(
    state.schemas.map((s) => s.name),
    ["chat", "health"],
  );
  assert.equal(state.coverageStatus, "unsupported");
  assert.equal(state.coverage, null);
  assert.deepEqual(state.unusedSchemas, []);
});

test("a failed count keeps the schemas and reports the coverage error", async () => {
  const { store } = setup({
    byPath: { status: 500, body: { error: "internal", message: "index busy" } },
  });
  await store.load();
  const state = get(store);
  assert.equal(state.status, "ready");
  assert.equal(state.coverageStatus, "error");
  assert.deepEqual(state.coverageError, {
    code: "internal",
    message: "index busy",
  });
});

test("a schema change re-reads coverage: a method turns covered, then back", async () => {
  const items = [item("http://h:1", "/grpc.health.v1.Health/Check", 2)];
  const { store, routes } = setup({ schemas: [chat], items });
  await store.load();
  assert.equal(get(store).coverage.origins[0].methods[0].schema, null);

  routes["GET /proto/schema"] = { items: [chat, health] };
  routes["GET /proto/schema/health"] = health;
  await store.onSchemaChanged({ name: "health", change: "added" });
  assert.equal(get(store).coverage.origins[0].methods[0].schema, "health");
  assert.equal(get(store).coverage.covered, 1);

  routes["GET /proto/schema"] = { items: [chat] };
  await store.onSchemaChanged({ name: "health", change: "removed" });
  assert.equal(get(store).coverage.origins[0].methods[0].schema, null);
  assert.equal(get(store).coverage.covered, 0);
});

test("a superseded count is dropped", async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const { store, switchConnection } = setup({
    byPath: async () => {
      await gate;
      return counted([item("http://old:1", "/chat.v1.ChatService/Send", 1)]);
    },
  });
  const loading = store.load();
  switchConnection();
  release();
  await loading;
  assert.equal(get(store).coverage, null);
});

const started = (framing) => ({
  pair_id: "p1",
  streamed: {
    request: framing ? { framing, ending: null } : null,
    response: null,
  },
});

test("a gRPC, gRPC-Web or Connect stream starting re-reads the counts once per burst", async () => {
  const { store, counts, lists } = setup({ items: [] });
  await store.load();
  assert.equal(counts().length, 1);
  store.onStreamStarted(started("grpc"));
  store.onStreamStarted(started("grpc-web"));
  store.onStreamStarted(started("connect"));
  await wait(60);
  assert.equal(counts().length, 2);
  assert.equal(lists(), 1, "the schemas aren't read again");
});

test("new gRPC traffic shows in its card after the re-read", async () => {
  const items = [];
  const { store } = setup({ byPath: () => counted(items) });
  await store.load();
  items.push(item("http://h:1", "/chat.v1.ChatService/Send", 1));
  store.onStreamStarted(started("grpc"));
  await wait(60);
  await store.settled();
  assert.deepEqual(get(store).coverage.origins[0].methods, [
    { path: "/chat.v1.ChatService/Send", calls: 1, schema: "chat" },
  ]);
});

test("an SSE, NDJSON or response-only stream starting reads nothing", async () => {
  const { store, counts } = setup();
  await store.load();
  store.onStreamStarted(started("sse"));
  store.onStreamStarted(started("ndjson"));
  store.onStreamStarted(started(null));
  store.onStreamStarted({
    pair_id: "p2",
    streamed: { request: null, response: { framing: "grpc" } },
  });
  await wait(60);
  assert.equal(counts().length, 1);
});

test("a stream starting before the section has loaded reads nothing", async () => {
  const { store, counts } = setup();
  store.onStreamStarted(started("grpc"));
  await wait(60);
  assert.equal(counts().length, 0);
});

test("clear() drops a pending re-read and forgets coverage", async () => {
  const { store, counts } = setup({
    items: [item("http://h:1", "/chat.v1.ChatService/Send", 1)],
  });
  await store.load();
  store.onStreamStarted(started("grpc"));
  store.clear();
  await wait(60);
  assert.equal(counts().length, 1);
  const state = get(store);
  assert.equal(state.coverageStatus, "loading");
  assert.equal(state.coverage, null);
  assert.deepEqual(state.unusedSchemas, []);
});

test("a card's fix that adds a matching schema turns that origin's methods covered", async () => {
  const { store, routes } = setup({
    schemas: [],
    items: [item("http://localhost:50073", "/chat.v1.ChatService/Send", 2)],
  });
  routes["POST /proto/schema"] = () => {
    routes["GET /proto/schema"] = { items: [{ name: "localhost", source: "proto", method_count: 2, added_at: chat.added_at }] };
    routes["GET /proto/schema/localhost"] = { ...chat, name: "localhost" };
    return { ...chat, name: "localhost", change: "added" };
  };
  await store.load();
  assert.equal(get(store).coverage.origins[0].missing, 1);
  await store.addFilesForOrigin("http://localhost:50073", [{ path: "chat.proto", content: "" }]);
  const { coverage } = get(store);
  assert.deepEqual(coverage.origins[0], {
    origin: "http://localhost:50073",
    methods: [{ path: "/chat.v1.ChatService/Send", calls: 2, schema: "localhost" }],
    missing: 0,
  });
  assert.equal(coverage.covered, 1);
});
