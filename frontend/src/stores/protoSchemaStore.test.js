// Settings → Protobuf Schemas: the open project's protobuf schemas over a
// fake service client, with the connection generations a switch bumps.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { fakeServiceClient } from "./fakeServiceClient.js";
import { createProtoSchemaApi } from "./protoSchemaApi.js";
import { ADD_KEY, addedText, createProtoSchemaStore } from "./createProtoSchemaStore.js";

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

test("refresh replaces the schemas from Marasi and keeps pending actions and refusals", async () => {
  let items = [chatSummary, testSummary];
  const gate = deferred();
  const { store } = setup({
    ...twoSchemas(),
    "GET /proto/schema": () => ({ items }),
    "POST /proto/schema": { status: 400, body: { error: "invalid_proto_schema", message: "chat.proto:1:1: syntax error" } },
    "DELETE /proto/schema/127.0.0.1": async () => {
      await gate.promise;
      return { name: "127.0.0.1", change: "removed" };
    },
  });
  await store.load();
  await store.addFiles("chat", [{ path: "chat.proto", content: "x" }]);
  const removing = store.remove("127.0.0.1");
  // Another client deleted chat while the stream was down.
  items = [testSummary];
  await store.refresh();
  const state = get(store);
  assert.deepEqual(state.schemas.map((s) => s.name), ["127.0.0.1"]);
  assert.deepEqual(state.pending, { "127.0.0.1": true });
  assert.deepEqual(state.errors, {
    [ADD_KEY]: { code: "invalid_proto_schema", message: "chat.proto:1:1: syntax error" },
  });
  gate.resolve();
  await removing;
});

// The add pane: .proto files, a descriptor set or a reflection fetch.

const chatAdded = (change) => ({ ...chatDetail, change });

test("addFiles posts the name and each file with its path", async () => {
  const { store, client } = setup({ ...twoSchemas(), "POST /proto/schema": chatAdded("added") });
  await store.load();
  const files = [
    { path: "chat/v1/chat.proto", content: 'import "chat/v1/types.proto";' },
    { path: "chat/v1/types.proto", content: "syntax = \"proto3\";" },
  ];
  const answer = await store.addFiles("chat", files);
  const post = client.calls.find((call) => call.method === "POST");
  assert.equal(post.path, "/proto/schema");
  assert.deepEqual(post.body, { name: "chat", files });
  assert.deepEqual(answer, { name: "chat", change: "added" });
});

test("addDescriptor posts the name and the descriptor set as base64", async () => {
  const { store, client } = setup({ ...twoSchemas(), "POST /proto/schema": chatAdded("added") });
  await store.load();
  await store.addDescriptor("chat", "CgRjaGF0");
  const post = client.calls.find((call) => call.method === "POST");
  assert.equal(post.path, "/proto/schema");
  assert.deepEqual(post.body, { name: "chat", descriptor_set: "CgRjaGF0" });
});

test("fetch posts the origin, the name and each header as Name: value", async () => {
  const { store, client } = setup({
    ...twoSchemas(),
    "POST /proto/schema/fetch": { ...testDetail, name: "interop", change: "added" },
  });
  await store.load();
  const answer = await store.fetch(" https://api.example:8443 ", " interop ", ["authorization: Bearer x", "  ", " x-tenant: 7 "]);
  const post = client.calls.find((call) => call.method === "POST");
  assert.equal(post.path, "/proto/schema/fetch");
  assert.deepEqual(post.body, {
    origin: "https://api.example:8443",
    name: "interop",
    headers: ["authorization: Bearer x", "x-tenant: 7"],
  });
  assert.deepEqual(answer, { name: "interop", change: "added" });
});

test("fetch with no name or headers sends only the origin", async () => {
  const { store, client } = setup({
    ...twoSchemas(),
    "POST /proto/schema/fetch": { ...testDetail, change: "added" },
  });
  await store.load();
  await store.fetch("http://127.0.0.1:9000", "", []);
  const post = client.calls.find((call) => call.method === "POST");
  assert.deepEqual(post.body, { origin: "http://127.0.0.1:9000" });
});

test("an add reloads the list, and reports a replaced schema apart from a new one", async () => {
  let items = [testSummary];
  let change = "added";
  const { store, reads } = setup({
    "GET /proto/schema": () => ({ items }),
    "GET /proto/schema/chat": chatDetail,
    "GET /proto/schema/127.0.0.1": testDetail,
    "POST /proto/schema": () => {
      items = [chatSummary, testSummary];
      return chatAdded(change);
    },
  });
  await store.load();
  const first = await store.addFiles("chat", [{ path: "chat.proto", content: "" }]);
  assert.equal(reads(), 2);
  assert.deepEqual(get(store).schemas.map((s) => s.name), ["chat", "127.0.0.1"]);
  assert.equal(addedText(first), "Added chat");
  change = "replaced";
  const second = await store.addFiles("chat", [{ path: "chat.proto", content: "" }]);
  assert.equal(addedText(second), "Replaced chat");
});

test("an add is pending on the add pane while it runs", async () => {
  const gate = deferred();
  const { store } = setup({
    ...twoSchemas(),
    "POST /proto/schema": async () => {
      await gate.promise;
      return chatAdded("added");
    },
  });
  await store.load();
  const adding = store.addDescriptor("chat", "CgRjaGF0");
  assert.deepEqual(get(store).pending, { [ADD_KEY]: true });
  gate.resolve();
  await adding;
  assert.deepEqual(get(store).pending, {});
});

// The refusal's message as it shows: Marasi's, except no reflection
// service, which the app words itself to suggest .proto files.
const shown = (code, message) =>
  code === "no_reflection_service" ? "This origin has no reflection service. Try .proto files." : message;

for (const [code, status, route] of [
  ["invalid_proto_schema", 400, "POST /proto/schema"],
  ["proto_schema_clash", 409, "POST /proto/schema"],
  ["invalid_proto_fetch", 400, "POST /proto/schema/fetch"],
  ["proto_fetch_failed", 502, "POST /proto/schema/fetch"],
  ["no_reflection_service", 422, "POST /proto/schema/fetch"],
  ["out_of_scope", 403, "POST /proto/schema/fetch"],
]) {
  test(`a ${code} refusal lands on the add pane with its message`, async () => {
    const message = `${code}: as Marasi words it`;
    const { store, reads } = setup({ ...twoSchemas(), [route]: { status, body: { error: code, message } } });
    await store.load();
    const answer = route.endsWith("fetch")
      ? await store.fetch("http://127.0.0.1:9000", "", [])
      : await store.addFiles("chat", [{ path: "chat.proto", content: "" }]);
    assert.equal(answer, null);
    const state = get(store);
    assert.deepEqual(state.errors, { [ADD_KEY]: { code, message: shown(code, message) } });
    assert.deepEqual(state.pending, {});
    assert.equal(reads(), 1);
  });
}

test("a new add clears the add pane's last refusal", async () => {
  let refuse = true;
  const { store } = setup({
    ...twoSchemas(),
    "POST /proto/schema": () =>
      refuse ? { status: 400, body: { error: "invalid_proto_schema", message: "chat.proto:1:1: syntax error" } } : chatAdded("added"),
  });
  await store.load();
  await store.addFiles("chat", [{ path: "chat.proto", content: "x" }]);
  refuse = false;
  await store.addFiles("chat", [{ path: "chat.proto", content: "" }]);
  assert.deepEqual(get(store).errors, {});
});

test("an add the connection switch superseded is dropped", async () => {
  const gate = deferred();
  const { store, switchConnection, reads } = setup({
    ...twoSchemas(),
    "POST /proto/schema/fetch": async () => {
      await gate.promise;
      return { ...testDetail, change: "replaced" };
    },
  });
  await store.load();
  const fetching = store.fetch("http://127.0.0.1:9000", "", []);
  switchConnection();
  gate.resolve();
  assert.equal(await fetching, null);
  assert.deepEqual(get(store).errors, {});
  assert.equal(reads(), 1);
});

test("a refusal the connection switch superseded is dropped", async () => {
  const gate = deferred();
  const { store, switchConnection } = setup({
    ...twoSchemas(),
    "POST /proto/schema": async () => {
      await gate.promise;
      return { status: 409, body: { error: "proto_schema_clash", message: "late" } };
    },
  });
  await store.load();
  const adding = store.addFiles("chat", [{ path: "chat.proto", content: "" }]);
  switchConnection();
  gate.resolve();
  assert.equal(await adding, null);
  assert.deepEqual(get(store).errors, {});
});

test("an unnamed fetch's reload and its own event, named after the host, collapse into one", async () => {
  const { store, reads } = setup({
    ...twoSchemas(),
    "POST /proto/schema/fetch": { ...testDetail, change: "added" },
  });
  await store.load();
  await store.fetch("http://127.0.0.1:9000", "", []);
  await store.onSchemaChanged({ name: "127.0.0.1", change: "added" });
  await store.settled();
  assert.equal(reads(), 2);
});

test("dismiss forgets the add pane's refusal", async () => {
  const { store } = setup({
    ...twoSchemas(),
    "POST /proto/schema": { status: 400, body: { error: "invalid_proto_schema", message: "bad" } },
  });
  await store.load();
  await store.addFiles("chat", [{ path: "chat.proto", content: "x" }]);
  store.dismiss(ADD_KEY);
  assert.deepEqual(get(store).errors, {});
});

// An origin card's fixes: Fetch by reflection and .proto files, keyed by the origin.

test("fetchForOrigin posts only the origin and returns the schema", async () => {
  const { store, client, reads } = setup({
    ...twoSchemas(),
    "POST /proto/schema/fetch": { ...testDetail, change: "added" },
  });
  await store.load();
  const answer = await store.fetchForOrigin("http://127.0.0.1:9000");
  const post = client.calls.find((call) => call.method === "POST");
  assert.equal(post.path, "/proto/schema/fetch");
  assert.deepEqual(post.body, { origin: "http://127.0.0.1:9000" });
  assert.deepEqual(answer, { name: "127.0.0.1", change: "added" });
  assert.equal(reads(), 2);
});

test("addFilesForOrigin adds the files named after the origin's host, without its port", async () => {
  const { store, client } = setup({
    ...twoSchemas(),
    "POST /proto/schema": { ...chatDetail, name: "api.example", change: "added" },
  });
  await store.load();
  const files = [{ path: "chat/v1/chat.proto", content: "syntax = \"proto3\";" }];
  const answer = await store.addFilesForOrigin("https://api.example:8443", files);
  const post = client.calls.find((call) => call.method === "POST");
  assert.equal(post.path, "/proto/schema");
  assert.deepEqual(post.body, { name: "api.example", files });
  assert.deepEqual(answer, { name: "api.example", change: "added" });
});

for (const [code, status, action] of [
  ["no_reflection_service", 422, "fetch"],
  ["proto_fetch_failed", 502, "fetch"],
  ["out_of_scope", 403, "fetch"],
  ["invalid_proto_schema", 400, "files"],
  ["proto_schema_clash", 409, "files"],
]) {
  test(`a ${code} refusal from a card lands on that origin, not the add pane`, async () => {
    const message = `${code}: as Marasi words it`;
    const route = action === "fetch" ? "POST /proto/schema/fetch" : "POST /proto/schema";
    const { store, reads } = setup({ ...twoSchemas(), [route]: { status, body: { error: code, message } } });
    await store.load();
    const origin = "http://localhost:50073";
    const answer =
      action === "fetch"
        ? await store.fetchForOrigin(origin)
        : await store.addFilesForOrigin(origin, [{ path: "chat.proto", content: "" }]);
    assert.equal(answer, null);
    const state = get(store);
    assert.deepEqual(state.errors, { [origin]: { code, message: shown(code, message) } });
    assert.deepEqual(state.pending, {});
    assert.equal(reads(), 1);
  });
}

test("a card's fix is pending on its origin alone while it runs", async () => {
  const gate = deferred();
  const { store } = setup({
    ...twoSchemas(),
    "POST /proto/schema/fetch": async () => {
      await gate.promise;
      return { ...testDetail, change: "added" };
    },
  });
  await store.load();
  const fetching = store.fetchForOrigin("http://127.0.0.1:9000");
  assert.deepEqual(get(store).pending, { "http://127.0.0.1:9000": true });
  gate.resolve();
  await fetching;
  assert.deepEqual(get(store).pending, {});
});

test("a card's new fix clears that origin's refusal and leaves another origin's", async () => {
  let refuse = true;
  const { store } = setup({
    ...twoSchemas(),
    "POST /proto/schema/fetch": (_query, body) =>
      refuse || body.origin === "http://b.example"
        ? { status: 422, body: { error: "no_reflection_service", message: "no reflection" } }
        : { ...testDetail, change: "added" },
  });
  await store.load();
  await store.fetchForOrigin("http://a.example");
  await store.fetchForOrigin("http://b.example");
  refuse = false;
  await store.fetchForOrigin("http://a.example");
  assert.deepEqual(Object.keys(get(store).errors), ["http://b.example"]);
});

test("a card's fix the connection switch superseded is dropped", async () => {
  const gate = deferred();
  const { store, switchConnection, reads } = setup({
    ...twoSchemas(),
    "POST /proto/schema": async () => {
      await gate.promise;
      return { status: 409, body: { error: "proto_schema_clash", message: "late" } };
    },
  });
  await store.load();
  const adding = store.addFilesForOrigin("http://127.0.0.1:9000", [{ path: "chat.proto", content: "" }]);
  switchConnection();
  gate.resolve();
  assert.equal(await adding, null);
  assert.deepEqual(get(store).errors, {});
  assert.equal(reads(), 1);
});
