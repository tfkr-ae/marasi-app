// Deleting a project from Projects: the service call and the recent
// project it drops (createProjectStore.js's remove).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createProjectApi } from "./projectApi.js";
import { createProjectStore } from "./createProjectStore.js";
import { serviceError, superseded } from "../lib/service/errors.js";

const acme = "/cfg/projects/acme.marasi";

// A service client whose POST /project/delete answers `answer(body)`; its
// bound links stay live until `leave()` (a connection switch).
function setup(answer = (body) => ({ name: body.name ?? "acme", project: body.path ?? `/cfg/projects/${body.name}.marasi` })) {
  const calls = [];
  const removedRecents = [];
  let generation = 0;
  const post = async (path, body) => {
    calls.push(`POST ${path} ${JSON.stringify(body)}`);
    if (path !== "/project/delete") throw new Error(`no route for POST ${path}`);
    return answer(body);
  };
  const client = {
    post,
    bind() {
      const mine = generation;
      const live = () => mine === generation;
      return {
        live,
        post: async (path, body) => {
          if (!live()) throw superseded(`POST ${path}`);
          const result = await post(path, body);
          if (!live()) throw superseded(`POST ${path}`);
          return result;
        },
      };
    },
    on: () => () => {},
  };
  const api = createProjectApi(client, {
    removeRecentProject: async (path) => removedRecents.push(path),
  });
  return { store: createProjectStore(api), calls, removedRecents, leave: () => generation++ };
}

const refusal = (status, code, message) => serviceError({ method: "POST", path: "/project/delete", status, body: { error: code, message } });

test("deleting a listed project sends its path and answers the deleted project", async () => {
  const { store, calls } = setup();

  const deleted = await store.remove({ path: acme });

  assert.deepEqual(calls, [`POST /project/delete {"path":"${acme}"}`]);
  assert.deepEqual(deleted, { status: "deleted", name: "acme", path: acme });
});

test("deleting by name sends the name", async () => {
  const { store, calls } = setup();

  await store.remove({ name: "acme" });

  assert.deepEqual(calls, ['POST /project/delete {"name":"acme"}']);
});

test("a delete drops the active connection's recent project", async () => {
  const { store, removedRecents } = setup();

  await store.remove({ path: acme });

  assert.deepEqual(removedRecents, [acme]);
});

test("a delete by name drops the recent at the path the service deleted", async () => {
  const { store, removedRecents } = setup();

  await store.remove({ name: "acme" });

  assert.deepEqual(removedRecents, [acme]);
});

for (const [status, code, message] of [
  [400, "invalid_project_request", "name or path is required"],
  [404, "project_not_found", "project not found"],
  [409, "project_is_open", "project is open"],
  [409, "project_already_open", "project is already open in another marasi instance"],
  [409, "not_a_project", "not a marasi project"],
  [409, "project_changed", "project changed"],
]) {
  test(`a ${code} refusal rejects with its code and message, and leaves the recents alone`, async () => {
    const { store, removedRecents } = setup(() => {
      throw refusal(status, code, message);
    });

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

test("a recent projects write that fails still reports the delete", async () => {
  const client = {
    post: async (_, body) => ({ name: "acme", project: body.path }),
    bind() {
      return { live: () => true, post: this.post };
    },
    on: () => () => {},
  };
  const errors = console.error;
  console.error = () => {};
  try {
    const store = createProjectStore(
      createProjectApi(client, {
        removeRecentProject: async () => {
          throw new Error("disk full");
        },
      }),
    );
    assert.deepEqual(await store.remove({ path: acme }), { status: "deleted", name: "acme", path: acme });
  } finally {
    console.error = errors;
  }
});
