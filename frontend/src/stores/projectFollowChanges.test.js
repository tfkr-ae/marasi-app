// Following project changes another client (the Marasi CLI, another app)
// makes on the active connection's service: the recent projects follow
// renames and deletes, and Projects hears to read its list again
// (createProjectStore.js's followChanges and onChanged).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createProjectApi } from "./projectApi.js";
import { createProjectStore } from "./createProjectStore.js";

const acme = "/cfg/projects/acme.marasi";
const beta = "/cfg/projects/beta.marasi";

// A service client whose events `emit` sends, and the app's recent
// projects per connection, written for the `active` one as the Go bindings
// are.
function setup() {
  const handlers = new Map();
  const client = {
    get: async () => ({ items: [] }),
    post: async () => ({}),
    bind: () => ({ live: () => true }),
    on(name, handler) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(handler);
      return () => handlers.get(name).delete(handler);
    },
  };
  const state = {
    active: "local",
    recents: {
      local: [{ name: "acme", path: acme, opened: "2026-12-01T00:00:00Z" }],
      remote: [{ name: "acme", path: acme, opened: "2026-12-01T00:00:00Z" }],
    },
  };
  const api = createProjectApi(client, {
    recentProjects: async () => state.recents[state.active],
    renameRecentProject: async (path, name, newPath) => {
      state.recents[state.active] = state.recents[state.active].map((r) => (r.path === path ? { ...r, name, path: newPath } : r));
    },
    removeRecentProject: async (path) => {
      state.recents[state.active] = state.recents[state.active].filter((r) => r.path !== path);
    },
  });
  const emit = (name, data) => [...(handlers.get(name) ?? [])].forEach((handler) => handler(data));
  return { store: createProjectStore(api), state, emit };
}

// Resolves once the store told its watchers about a change.
const nextChange = (store) =>
  new Promise((resolve) => {
    const stop = store.onChanged((event) => {
      stop();
      resolve(event);
    });
  });

test("another client's rename moves the active connection's recent project and tells Projects", async () => {
  const { store, state, emit } = setup();
  store.followChanges();

  const changed = nextChange(store);
  emit("project.renamed", { name: "acme", project: acme, new_name: "beta", new_project: beta });

  assert.equal(await changed, "project.renamed");
  assert.deepEqual(state.recents.local, [{ name: "beta", path: beta, opened: "2026-12-01T00:00:00Z" }]);
});

test("another client's delete drops the active connection's recent project and tells Projects", async () => {
  const { store, state, emit } = setup();
  store.followChanges();

  const changed = nextChange(store);
  emit("project.deleted", { name: "acme", project: acme });

  assert.equal(await changed, "project.deleted");
  assert.deepEqual(state.recents.local, []);
});

test("another client's duplicate tells Projects and leaves the recent projects alone", async () => {
  const { store, state, emit } = setup();
  store.followChanges();

  const changed = nextChange(store);
  emit("project.duplicated", { name: "acme", project: acme, new_name: "acme-copy", new_project: "/cfg/projects/acme-copy.marasi" });

  assert.equal(await changed, "project.duplicated");
  assert.deepEqual(state.recents.local, [{ name: "acme", path: acme, opened: "2026-12-01T00:00:00Z" }]);
});

test("each change follows on the connection active when it arrives, not on another", async () => {
  const { store, state, emit } = setup();
  store.followChanges();

  let changed = nextChange(store);
  emit("project.renamed", { name: "acme", project: acme, new_name: "beta", new_project: beta });
  await changed;
  assert.deepEqual(state.recents.remote, [{ name: "acme", path: acme, opened: "2026-12-01T00:00:00Z" }]);

  state.active = "remote";
  changed = nextChange(store);
  emit("project.deleted", { name: "acme", project: acme });
  await changed;

  assert.deepEqual(state.recents.local, [{ name: "beta", path: beta, opened: "2026-12-01T00:00:00Z" }]);
  assert.deepEqual(state.recents.remote, []);
});

test("Projects reading its list after a change sees the moved recent project", async () => {
  const { store, emit } = setup();
  store.followChanges();
  const listed = new Promise((resolve) => store.onChanged(() => resolve(store.list())));

  emit("project.renamed", { name: "acme", project: acme, new_name: "beta", new_project: beta });

  const { projects } = await listed;
  assert.deepEqual(projects.map((p) => [p.name, p.path]), [["beta", beta]]);
});

test("Projects stops hearing changes once it stops watching, and so does the store once it stops following", async () => {
  const { store, state, emit } = setup();
  const stopFollowing = store.followChanges();
  const heard = [];
  const stopWatching = store.onChanged((event) => heard.push(event));
  stopWatching();
  const changed = nextChange(store);
  emit("project.duplicated", { name: "acme", project: acme, new_name: "c", new_project: "/cfg/projects/c.marasi" });
  await changed;
  stopFollowing();

  emit("project.deleted", { name: "acme", project: acme });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepEqual(heard, []);
  assert.equal(state.recents.local.length, 1);
});
