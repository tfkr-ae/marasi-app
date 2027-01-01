// Waypoints over the service: createWaypointStore (over a fake service
// client) tracks canonical hosts-style text, structured items, remote event
// revisions, and dirty editor state, and saves full hosts text via
// PUT /waypoint/text while guarding against superseded project switches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createWaypointStore } from "./createWaypointStore.js";
import { serviceError } from "../lib/service/errors.js";

// The service's waypoint routes over an in-memory hosts file + list, recording calls.
function fakeService({ items: initialItems = [], text: initialText = "" } = {}) {
  let items = initialItems.map((item) => ({ ...item }));
  let text = initialText;
  const calls = [];
  const snapshot = () => ({ items: items.map((item) => ({ ...item })), text });
  return {
    calls,
    get: async (path) => {
      calls.push(["GET", path]);
      assert.equal(path, "/waypoint");
      return snapshot();
    },
    put: async (path, body) => {
      calls.push(["PUT", path, body]);
      assert.equal(path, "/waypoint/text");
      text = body.text.replace(/\r\n?/g, "\n");
      // Minimal item extraction for the fake service.
      items = [];
      for (const raw of text.split("\n")) {
        const line = raw.split("#")[0].trim();
        if (!line) continue;
        const [override, ...hosts] = line.split(/\s+/);
        for (const hostname of hosts) items.push({ hostname, override });
      }
      return snapshot();
    },
    post: async (path, body) => {
      calls.push(["POST", path, body]);
      const known = items.some((item) => item.hostname === body.hostname);
      if (path === "/waypoint") {
        if (known) throw serviceError({ method: "POST", path, status: 409, body: { error: "waypoint_already_exists" } });
        items.push({ ...body });
      } else if (path === "/waypoint/update") {
        items = items.map((item) => (item.hostname === body.hostname ? { ...body } : item));
      } else {
        throw serviceError({ method: "POST", path, status: 404, body: null, text: "404 page not found" });
      }
      text = items.map((i) => `${i.override} ${i.hostname}`).join("\n");
      return snapshot();
    },
    del: async (path, body) => {
      calls.push(["DELETE", path, body]);
      items = items.filter((item) => item.hostname !== body.hostname);
      text = items.map((i) => `${i.override} ${i.hostname}`).join("\n");
      return snapshot();
    },
  };
}

test("load populates hosts text and items and marks the store loaded", async () => {
  const client = fakeService({
    items: [{ hostname: "app.internal", override: "10.0.0.5" }],
    text: "# lab\n10.0.0.5 app.internal\n",
  });
  const store = createWaypointStore(client);
  await store.load();
  const state = get(store);
  assert.equal(state.text, "# lab\n10.0.0.5 app.internal\n");
  assert.deepEqual(state.items, [{ hostname: "app.internal", override: "10.0.0.5" }]);
  assert.equal(state.loaded, true);
  assert.equal(state.remoteRevision, 0);
  assert.equal(state.dirty, false);
});

test("load synthesizes hosts lines when an older service omits text", async () => {
  const store = createWaypointStore({
    get: async () => ({ items: [{ hostname: "a.test:443", override: "127.0.0.1:8443" }] }),
  });
  await store.load();
  const state = get(store);
  assert.equal(state.text, "127.0.0.1:8443 a.test:443");
  assert.deepEqual(state.items, [{ hostname: "a.test:443", override: "127.0.0.1:8443" }]);
});

test("saveText sends PUT /waypoint/text, updates text and items, and clears dirty", async () => {
  const client = fakeService();
  const store = createWaypointStore(client);
  store.setDirty(true);
  await store.saveText("# lab\n10.0.0.5 app.internal api.internal\n");
  assert.deepEqual(client.calls, [
    ["PUT", "/waypoint/text", { text: "# lab\n10.0.0.5 app.internal api.internal\n" }],
  ]);
  const state = get(store);
  assert.equal(state.text, "# lab\n10.0.0.5 app.internal api.internal\n");
  assert.deepEqual(state.items, [
    { hostname: "app.internal", override: "10.0.0.5" },
    { hostname: "api.internal", override: "10.0.0.5" },
  ]);
  assert.equal(state.dirty, false);
  assert.equal(state.remoteRevision, 0);
});

test("a refused saveText passes structured errors on and leaves saved state and dirty intact", async () => {
  const client = fakeService({
    items: [{ hostname: "app.internal", override: "10.0.0.5" }],
    text: "10.0.0.5 app.internal",
  });
  const store = createWaypointStore(client);
  await store.load();
  store.setDirty(true);
  client.put = async (path) => {
    throw serviceError({
      method: "PUT",
      path,
      status: 400,
      body: {
        error: "invalid_waypoint_request",
        message: 'line 1: expected "<override> <hostname> [hostname...]", got only "10.0.0.5"',
        errors: [{ line: 1, message: 'expected "<override> <hostname> [hostname...]", got only "10.0.0.5"' }],
      },
    });
  };
  await assert.rejects(
    store.saveText("10.0.0.5"),
    (err) => err?.code === "invalid_waypoint_request" && err?.body?.errors?.[0]?.line === 1,
  );
  const state = get(store);
  assert.equal(state.text, "10.0.0.5 app.internal");
  assert.equal(state.dirty, true);
});

test("incoming waypoint.* events update saved state and bump remoteRevision only when changed", async () => {
  const client = fakeService({
    items: [{ hostname: "a.test", override: "10.0.0.1" }],
    text: "10.0.0.1 a.test",
  });
  const store = createWaypointStore(client);
  await store.load();

  // Echo of identical state does not bump remoteRevision.
  store.onChanged({ items: [{ hostname: "a.test", override: "10.0.0.1" }], text: "10.0.0.1 a.test" });
  assert.equal(get(store).remoteRevision, 0);

  // External change bumps remoteRevision and preserves dirty flag for the editor to handle.
  store.setDirty(true);
  store.onChanged({
    items: [{ hostname: "b.test", override: "10.0.0.2" }],
    text: "# from cli\n10.0.0.2 b.test\n",
  });
  const state = get(store);
  assert.equal(state.text, "# from cli\n10.0.0.2 b.test\n");
  assert.deepEqual(state.items, [{ hostname: "b.test", override: "10.0.0.2" }]);
  assert.equal(state.remoteRevision, 1);
  assert.equal(state.dirty, true);
});

test("a resync load after already loaded bumps remoteRevision when text changed", async () => {
  let payload = { items: [{ hostname: "a.test", override: "10.0.0.1" }], text: "10.0.0.1 a.test" };
  const store = createWaypointStore({ get: async () => payload });
  await store.load();
  assert.equal(get(store).remoteRevision, 0);

  payload = { items: [{ hostname: "b.test", override: "10.0.0.2" }], text: "10.0.0.2 b.test" };
  await store.load();
  assert.equal(get(store).text, "10.0.0.2 b.test");
  assert.equal(get(store).remoteRevision, 1);
});

test("clear resets text, items, loaded, remoteRevision and dirty", async () => {
  const store = createWaypointStore(
    fakeService({ items: [{ hostname: "a.test:443", override: "x:1" }], text: "x:1 a.test:443" }),
  );
  await store.load();
  store.setDirty(true);
  store.onChanged({ items: [{ hostname: "b.test", override: "y" }], text: "y b.test" });
  store.clear();
  assert.deepEqual(get(store), {
    text: "",
    items: [],
    loaded: false,
    remoteRevision: 0,
    dirty: false,
  });
});

test("a load the project switch superseded changes nothing when its answer comes late", async () => {
  let answer;
  const answers = [
    new Promise((resolve) => (answer = resolve)),
    Promise.resolve({ items: [{ hostname: "b.test", override: "127.0.0.1" }], text: "127.0.0.1 b.test" }),
  ];
  const store = createWaypointStore({ get: () => answers.shift() });
  const superseded = store.load();
  store.clear();
  await store.load();
  answer({ items: [{ hostname: "a.test", override: "10.0.0.1" }], text: "10.0.0.1 a.test" });
  await superseded;
  assert.equal(get(store).text, "127.0.0.1 b.test");
  assert.deepEqual(get(store).items, [{ hostname: "b.test", override: "127.0.0.1" }]);
});

test("a saveText superseded by clear does not overwrite the next project's state", async () => {
  let finishPut;
  const store = createWaypointStore({
    put: () => new Promise((resolve) => (finishPut = resolve)),
    get: async () => ({ items: [{ hostname: "b.test", override: "127.0.0.1" }], text: "127.0.0.1 b.test" }),
  });
  const pending = store.saveText("10.0.0.1 a.test");
  store.clear();
  await store.load();
  finishPut({ items: [{ hostname: "a.test", override: "10.0.0.1" }], text: "10.0.0.1 a.test" });
  await pending;
  assert.equal(get(store).text, "127.0.0.1 b.test");
});

test("saving a new waypoint adds it and updates existing ones via single-entry routes", async () => {
  const client = fakeService();
  const store = createWaypointStore(client);
  await store.save("a.test:443", "127.0.0.1:8443");
  assert.deepEqual(get(store).items, [{ hostname: "a.test:443", override: "127.0.0.1:8443" }]);
  await store.save("a.test:443", "127.0.0.1:9443");
  assert.deepEqual(get(store).items, [{ hostname: "a.test:443", override: "127.0.0.1:9443" }]);
  await store.remove("a.test:443");
  assert.deepEqual(get(store).items, []);
});
