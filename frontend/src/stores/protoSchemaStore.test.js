// Settings → Protobuf Schemas: the open project's protobuf schemas over a
// fake service client, with the connection generations a switch bumps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { createProtoSchemaApi } from "./protoSchemaApi.js";
import { createProtoSchemaStore } from "./createProtoSchemaStore.js";

const chatSummary = {
  name: "chat",
  source: "proto",
  method_count: 2,
  added_at: "2026-12-05T08:00:00Z",
};
const chatDetail = {
  ...chatSummary,
  services: [
    {
      name: "chat.v1.ChatService",
      methods: [
        {
          name: "Send",
          path: "/chat.v1.ChatService/Send",
          input: "chat.v1.SendRequest",
          output: "chat.v1.SendReply",
          client_streaming: false,
          server_streaming: false,
        },
        {
          name: "Subscribe",
          path: "/chat.v1.ChatService/Subscribe",
          input: "chat.v1.SubscribeRequest",
          output: "chat.v1.Event",
          client_streaming: false,
          server_streaming: true,
        },
      ],
    },
  ],
  messages: ["chat.v1.Event", "chat.v1.SendReply", "chat.v1.SendRequest", "chat.v1.SubscribeRequest"],
};
const testSummary = {
  name: "127.0.0.1",
  source: "reflection",
  origin: "http://127.0.0.1:9000",
  method_count: 0,
  added_at: "2026-12-05T09:30:00Z",
};
const testDetail = { ...testSummary, services: [], messages: [] };

const noProject = { status: 404, body: { error: "not_found", message: "no project is open" } };

function deferred() {
  let resolve;
  const promise = new Promise((res) => (resolve = res));
  return { promise, resolve };
}

// The fake client with bind(): a link answers live() until switchConnection().
function setup(routes) {
  const client = fakeServiceClient(routes);
  let generation = 0;
  client.bind = () => {
    const bound = generation;
    return { ...client, live: () => bound === generation };
  };
  const store = createProtoSchemaStore(createProtoSchemaApi(client));
  return {
    client,
    store,
    switchConnection: () => generation++,
    reads: () => client.calls.filter((call) => call.method === "GET" && call.path === "/proto/schema").length,
  };
}

const twoSchemas = () => ({
  "GET /proto/schema": { items: [chatSummary, testSummary] },
  "GET /proto/schema/chat": chatDetail,
  "GET /proto/schema/127.0.0.1": testDetail,
});

test("the list and each schema's detail map into schemas", async () => {
  const { store } = setup(twoSchemas());
  await store.load();
  const state = get(store);
  assert.equal(state.status, "ready");
  assert.deepEqual(state.schemas, [
    {
      name: "chat",
      source: "proto",
      origin: "",
      addedAt: "2026-12-05T08:00:00Z",
      methodCount: 2,
      services: [
        {
          name: "chat.v1.ChatService",
          methods: [
            {
              name: "Send",
              path: "/chat.v1.ChatService/Send",
              input: "chat.v1.SendRequest",
              output: "chat.v1.SendReply",
              clientStreaming: false,
              serverStreaming: false,
            },
            {
              name: "Subscribe",
              path: "/chat.v1.ChatService/Subscribe",
              input: "chat.v1.SubscribeRequest",
              output: "chat.v1.Event",
              clientStreaming: false,
              serverStreaming: true,
            },
          ],
        },
      ],
      messages: ["chat.v1.Event", "chat.v1.SendReply", "chat.v1.SendRequest", "chat.v1.SubscribeRequest"],
    },
    {
      name: "127.0.0.1",
      source: "reflection",
      origin: "http://127.0.0.1:9000",
      addedAt: "2026-12-05T09:30:00Z",
      methodCount: 0,
      services: [],
      messages: [],
    },
  ]);
});

test("the store starts loading with no schemas", () => {
  const { store } = setup(twoSchemas());
  assert.equal(get(store).status, "loading");
  assert.deepEqual(get(store).schemas, []);
});

test("an empty list gives no schemas", async () => {
  const { store } = setup({ "GET /proto/schema": { items: [] } });
  await store.load();
  assert.equal(get(store).status, "ready");
  assert.deepEqual(get(store).schemas, []);
});

test("a schema name is escaped in its detail route", async () => {
  const { store, client } = setup({
    "GET /proto/schema": { items: [{ ...chatSummary, name: "a/b c" }] },
    "GET /proto/schema/a%2Fb%20c": { ...chatDetail, name: "a/b c" },
  });
  await store.load();
  assert.deepEqual(get(store).schemas.map((s) => s.name), ["a/b c"]);
  assert.ok(client.calls.some((call) => call.path === "/proto/schema/a%2Fb%20c"));
});

test("a schema deleted between the list and its detail is left out", async () => {
  const { store } = setup({
    "GET /proto/schema": { items: [chatSummary, testSummary] },
    "GET /proto/schema/chat": chatDetail,
  });
  await store.load();
  assert.equal(get(store).status, "ready");
  assert.deepEqual(get(store).schemas.map((s) => s.name), ["chat"]);
});

test("no open project gives no-project", async () => {
  const { store } = setup({ "GET /proto/schema": noProject });
  await store.load();
  assert.equal(get(store).status, "no-project");
  assert.deepEqual(get(store).schemas, []);
});

test("a Marasi without the schema routes gives unsupported", async () => {
  const { store } = setup({});
  await store.load();
  assert.equal(get(store).status, "unsupported");
});

test("a Marasi answering an unknown route in plain text gives unsupported", async () => {
  const { store } = setup({ "GET /proto/schema": { status: 404 } });
  await store.load();
  assert.equal(get(store).status, "unsupported");
});

test("any other failure gives error with the service's message", async () => {
  const { store } = setup({
    "GET /proto/schema": { status: 500, body: { error: "internal_server_error", message: "disk full" } },
  });
  await store.load();
  const state = get(store);
  assert.equal(state.status, "error");
  assert.deepEqual(state.error, { code: "internal_server_error", message: "disk full" });
});

test("a superseded load is dropped", async () => {
  const gate = deferred();
  const { store, switchConnection } = setup({
    "GET /proto/schema": async () => {
      await gate.promise;
      return { items: [chatSummary] };
    },
    "GET /proto/schema/chat": chatDetail,
  });
  const loading = store.load();
  switchConnection();
  gate.resolve();
  await loading;
  assert.equal(get(store).status, "loading");
  assert.deepEqual(get(store).schemas, []);
});

test("a load that clear() superseded is dropped", async () => {
  const gate = deferred();
  const { store } = setup({
    "GET /proto/schema": async () => {
      await gate.promise;
      return { items: [chatSummary] };
    },
    "GET /proto/schema/chat": chatDetail,
  });
  const loading = store.load();
  store.clear();
  gate.resolve();
  await loading;
  assert.deepEqual(get(store).schemas, []);
});

test("clear() forgets the last project's schemas", async () => {
  const { store } = setup(twoSchemas());
  await store.load();
  store.clear();
  assert.equal(get(store).status, "loading");
  assert.deepEqual(get(store).schemas, []);
});

test("remove deletes the schema and the list updates", async () => {
  let items = [chatSummary, testSummary];
  const { store, client } = setup({
    "GET /proto/schema": () => ({ items }),
    "GET /proto/schema/chat": chatDetail,
    "GET /proto/schema/127.0.0.1": testDetail,
    "DELETE /proto/schema/chat": () => {
      items = [testSummary];
      return { name: "chat", change: "removed" };
    },
  });
  await store.load();
  assert.equal(await store.remove("chat"), true);
  assert.ok(client.calls.some((call) => call.method === "DELETE" && call.path === "/proto/schema/chat"));
  assert.deepEqual(get(store).schemas.map((s) => s.name), ["127.0.0.1"]);
  assert.deepEqual(get(store).pending, {});
});

test("remove is pending while the delete runs", async () => {
  const gate = deferred();
  const { store } = setup({
    ...twoSchemas(),
    "DELETE /proto/schema/chat": async () => {
      await gate.promise;
      return { name: "chat", change: "removed" };
    },
  });
  await store.load();
  const removing = store.remove("chat");
  assert.deepEqual(get(store).pending, { chat: true });
  gate.resolve();
  await removing;
  assert.deepEqual(get(store).pending, {});
});

test("a refused delete keeps the schema and records the refusal on it", async () => {
  const { store } = setup({
    ...twoSchemas(),
    "DELETE /proto/schema/chat": { status: 500, body: { error: "internal_server_error", message: "disk full" } },
  });
  await store.load();
  assert.equal(await store.remove("chat"), false);
  const state = get(store);
  assert.deepEqual(state.schemas.map((s) => s.name), ["chat", "127.0.0.1"]);
  assert.deepEqual(state.errors, { chat: { code: "internal_server_error", message: "disk full" } });
  assert.deepEqual(state.pending, {});
});

test("a delete the connection switch superseded is dropped", async () => {
  const gate = deferred();
  const { store, switchConnection, reads } = setup({
    ...twoSchemas(),
    "DELETE /proto/schema/chat": async () => {
      await gate.promise;
      return { status: 500, body: { error: "internal_server_error", message: "late" } };
    },
  });
  await store.load();
  const removing = store.remove("chat");
  switchConnection();
  gate.resolve();
  assert.equal(await removing, false);
  assert.deepEqual(get(store).errors, {});
  assert.equal(reads(), 1);
});

test("proto.schema.changed reloads a shown list", async () => {
  let items = [chatSummary];
  const { store } = setup({
    "GET /proto/schema": () => ({ items }),
    "GET /proto/schema/chat": chatDetail,
    "GET /proto/schema/127.0.0.1": testDetail,
  });
  await store.load();
  items = [chatSummary, testSummary];
  await store.onSchemaChanged({ name: "127.0.0.1", change: "added" });
  assert.deepEqual(get(store).schemas.map((s) => s.name), ["chat", "127.0.0.1"]);
});

test("proto.schema.changed before the section has loaded reads nothing", async () => {
  const { store, reads } = setup(twoSchemas());
  await store.onSchemaChanged({ name: "chat", change: "added" });
  assert.equal(reads(), 0);
});

test("events in a burst collapse into one more read", async () => {
  const gate = deferred();
  let gated = false;
  const { store, reads } = setup({
    ...twoSchemas(),
    "GET /proto/schema": async () => {
      if (gated) await gate.promise;
      return { items: [chatSummary, testSummary] };
    },
  });
  await store.load();
  gated = true;
  const first = store.onSchemaChanged({ name: "a", change: "added" });
  store.onSchemaChanged({ name: "b", change: "added" });
  store.onSchemaChanged({ name: "c", change: "added" });
  gated = false;
  gate.resolve();
  await first;
  await store.settled();
  assert.equal(reads(), 3);
});

test("a delete's reload and its own event collapse into one reload", async () => {
  let items = [chatSummary, testSummary];
  const { store, reads } = setup({
    "GET /proto/schema": () => ({ items }),
    "GET /proto/schema/chat": chatDetail,
    "GET /proto/schema/127.0.0.1": testDetail,
    "DELETE /proto/schema/chat": () => {
      items = [testSummary];
      return { name: "chat", change: "removed" };
    },
  });
  await store.load();
  await store.remove("chat");
  await store.onSchemaChanged({ name: "chat", change: "removed" });
  await store.settled();
  assert.equal(reads(), 2);
});

test("a delete's event arriving before its answer still reloads once", async () => {
  let items = [chatSummary, testSummary];
  const gate = deferred();
  const { store, reads } = setup({
    "GET /proto/schema": () => ({ items }),
    "GET /proto/schema/chat": chatDetail,
    "GET /proto/schema/127.0.0.1": testDetail,
    "DELETE /proto/schema/chat": async () => {
      items = [testSummary];
      await gate.promise;
      return { name: "chat", change: "removed" };
    },
  });
  await store.load();
  const removing = store.remove("chat");
  await Promise.resolve();
  await store.onSchemaChanged({ name: "chat", change: "removed" });
  gate.resolve();
  await removing;
  await store.settled();
  assert.equal(reads(), 2);
  assert.deepEqual(get(store).schemas.map((s) => s.name), ["127.0.0.1"]);
});

test("refresh reads a shown list again and leaves an unshown one alone", async () => {
  const { store, reads } = setup(twoSchemas());
  await store.refresh();
  assert.equal(reads(), 0);
  await store.load();
  await store.refresh();
  assert.equal(reads(), 2);
});
