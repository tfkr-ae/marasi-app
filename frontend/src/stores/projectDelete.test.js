// Deleting a project from Projects: the service call and the recent
// project it drops (createProjectStore.js's remove).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createProjectApi } from "./projectApi.js";
import { createProjectStore } from "./createProjectStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const acme = "/cfg/projects/acme.marasi";

// A service client whose POST /project/delete answers `answer(body)`; its
// bound links stay live until `leave()` (a connection switch).
function setup(answer = (body) => ({ name: body.name ?? "acme", project: body.path ?? `/cfg/projects/${body.name}.marasi` })) {
  const removedRecents = [];
  const client = fakeServiceClient({ "POST /project/delete": (_q, body) => answer(body) });
  const api = createProjectApi(client, {
    removeRecentProject: async (path) => removedRecents.push(path),
  });
  return { store: createProjectStore(api), calls: client.calls, removedRecents, leave: client.leave };
}

test("deleting a listed project sends its path and answers the deleted project", async () => {
  const { store, calls } = setup();

  const deleted = await store.remove({ path: acme });

  assert.deepEqual(calls, [{ method: "POST", path: "/project/delete", query: undefined, body: { path: acme } }]);
  assert.deepEqual(deleted, { status: "deleted", name: "acme", path: acme });
});

test("deleting by name sends the name", async () => {
  const { store, calls } = setup();

  await store.remove({ name: "acme" });

  assert.deepEqual(calls, [{ method: "POST", path: "/project/delete", query: undefined, body: { name: "acme" } }]);
});

test("a delete by name drops the recent at the path the service deleted", async () => {
  const { store, removedRecents } = setup();

  await store.remove({ name: "acme" });

  assert.deepEqual(removedRecents, [acme]);
});

for (const [status, code, message] of [
  [409, "project_is_open", "project is open"],
  [409, "project_already_open", "project is already open in another marasi instance"],
]) {
  test(`a ${code} refusal rejects with its code and message, and leaves the recents alone`, async () => {
    const { store, removedRecents } = setup(() => ({ status, body: { error: code, message } }));

    await assert.rejects(store.remove({ path: acme }), (err) => {
      // Another instance's lock reads as project_locked, as for an open.
      assert.equal(err.code, code === "project_already_open" ? "project_locked" : code);
      assert.equal(err.body.message, message);
      return true;
    });
    assert.deepEqual(removedRecents, []);
  });
}

test("a delete the connection switch superseded answers superseded and touches no recents", async () => {
  let leave;
  const s = setup((body) => {
    leave();
    return { name: "acme", project: body.path };
  });
  leave = s.leave;

  assert.deepEqual(await s.store.remove({ path: acme }), { status: "superseded" });
  assert.deepEqual(s.removedRecents, []);
});

test("a recent projects write that fails still reports the delete", async (t) => {
  const client = fakeServiceClient({
    "POST /project/delete": (_q, body) => ({ name: "acme", project: body.path }),
  });
  t.mock.method(console, "error", () => {});
  const store = createProjectStore(
    createProjectApi(client, {
      removeRecentProject: async () => {
        throw new Error("disk full");
      },
    }),
  );
  assert.deepEqual(await store.remove({ path: acme }), { status: "deleted", name: "acme", path: acme });
});
