// Renaming a project from Projects: the service call and the recent
// projects that follow it (createProjectStore.js's rename).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createProjectApi } from "./projectApi.js";
import { createProjectStore } from "./createProjectStore.js";
import { serviceError, superseded } from "../lib/service/errors.js";

const acme = "/cfg/projects/acme.marasi";

// A service client whose POST /project/rename answers `answer(body)`; its
// bound links stay live until `leave()` (a connection switch).
function setup(answer = (body) => ({ name: body.new_name, project: `/cfg/projects/${body.new_name}.marasi` })) {
  const calls = [];
  const renamedRecents = [];
  let generation = 0;
  const post = async (path, body) => {
    calls.push(`POST ${path} ${JSON.stringify(body)}`);
    if (path !== "/project/rename") throw new Error(`no route for POST ${path}`);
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
    renameRecentProject: async (path, name, newPath) => renamedRecents.push([path, name, newPath]),
  });
  return { store: createProjectStore(api), calls, renamedRecents, leave: () => generation++ };
}

const refusal = (status, code, message) => serviceError({ method: "POST", path: "/project/rename", status, body: { error: code, message } });

test("renaming a listed project sends its path and the new name, and answers the renamed project", async () => {
  const { store, calls } = setup();

  const renamed = await store.rename({ path: acme }, "acme-2026");

  assert.deepEqual(calls, [`POST /project/rename {"path":"${acme}","new_name":"acme-2026"}`]);
  assert.deepEqual(renamed, { status: "renamed", name: "acme-2026", path: "/cfg/projects/acme-2026.marasi" });
});

test("renaming by name sends the name", async () => {
  const { store, calls } = setup();

  await store.rename({ name: "acme" }, "beta");

  assert.deepEqual(calls, ['POST /project/rename {"name":"acme","new_name":"beta"}']);
});

test("a rename moves the active connection's recent project to the new name and path", async () => {
  const { store, renamedRecents } = setup();

  await store.rename({ path: acme }, "acme-2026");

  assert.deepEqual(renamedRecents, [[acme, "acme-2026", "/cfg/projects/acme-2026.marasi"]]);
});

for (const [status, code, message] of [
  [400, "invalid_project_request", "new_name: invalid project name: path separators are not allowed"],
  [404, "project_not_found", "project not found"],
  [409, "project_is_open", "project is open"],
  [409, "project_already_open", "project is already open in another marasi instance"],
  [409, "project_name_taken", "project name taken"],
  [409, "not_a_project", "not a marasi project"],
  [409, "project_changed", "project changed"],
]) {
  test(`a ${code} refusal rejects with its code and message, and leaves the recents alone`, async () => {
    const { store, renamedRecents } = setup(() => {
      throw refusal(status, code, message);
    });

    await assert.rejects(store.rename({ path: acme }, "beta"), (err) => {
      // Another instance's lock reads as project_locked, as for an open.
      assert.equal(err.code, code === "project_already_open" ? "project_locked" : code);
      assert.equal(err.body.message, message);
      return true;
    });
    assert.deepEqual(renamedRecents, []);
  });
}

test("a rename the connection switch superseded answers superseded and touches no recents", async () => {
  let leave;
  const s = setup((body) => {
    leave();
    return { name: body.new_name, project: `/cfg/projects/${body.new_name}.marasi` };
  });
  leave = s.leave;

  assert.deepEqual(await s.store.rename({ path: acme }, "beta"), { status: "superseded" });
  assert.deepEqual(s.renamedRecents, []);
});

test("a recent projects write that fails still reports the rename", async () => {
  const client = {
    post: async (_, body) => ({ name: body.new_name, project: `/p/${body.new_name}.marasi` }),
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
        renameRecentProject: async () => {
          throw new Error("disk full");
        },
      }),
    );
    assert.deepEqual(await store.rename({ path: acme }, "beta"), { status: "renamed", name: "beta", path: "/p/beta.marasi" });
  } finally {
    console.error = errors;
  }
});
