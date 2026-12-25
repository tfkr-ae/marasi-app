// Duplicating a project from Projects (createProjectStore.js's duplicate).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createProjectApi } from "./projectApi.js";
import { createProjectStore } from "./createProjectStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const acme = "/cfg/projects/acme.marasi";

// A service client whose POST /project/duplicate answers `answer(body)`;
// its bound links stay live until `leave()` (a connection switch).
function setup(answer = (body) => ({ name: body.new_name, project: `/cfg/projects/${body.new_name}.marasi` })) {
  const client = fakeServiceClient({ "POST /project/duplicate": (_q, body) => answer(body) });
  return { store: createProjectStore(createProjectApi(client, {})), calls: client.calls, leave: client.leave };
}

test("duplicating a listed project sends its path and the copy's name, and answers the copy", async () => {
  const { store, calls } = setup();

  const copy = await store.duplicate({ path: acme }, "acme-copy");

  assert.deepEqual(calls, [{ method: "POST", path: "/project/duplicate", query: undefined, body: { path: acme, new_name: "acme-copy" } }]);
  assert.deepEqual(copy, { status: "duplicated", name: "acme-copy", path: "/cfg/projects/acme-copy.marasi" });
});

test("duplicating by name sends the name", async () => {
  const { store, calls } = setup();

  await store.duplicate({ name: "acme" }, "acme-copy");

  assert.deepEqual(calls, [{ method: "POST", path: "/project/duplicate", query: undefined, body: { name: "acme", new_name: "acme-copy" } }]);
});

for (const [status, code, message] of [
  [409, "project_already_open", "project is already open in another marasi instance"],
  [409, "project_name_taken", "project name taken"],
]) {
  test(`a ${code} refusal rejects with its code and message`, async () => {
    const { store } = setup(() => ({ status, body: { error: code, message } }));

    await assert.rejects(store.duplicate({ path: acme }, "acme-copy"), (err) => {
      // Another instance's lock reads as project_locked, as for an open.
      assert.equal(err.code, code === "project_already_open" ? "project_locked" : code);
      assert.equal(err.body.message, message);
      return true;
    });
  });
}

test("a duplicate the connection switch superseded answers superseded", async () => {
  let leave;
  const s = setup((body) => {
    leave();
    return { name: body.new_name, project: `/cfg/projects/${body.new_name}.marasi` };
  });
  leave = s.leave;

  assert.deepEqual(await s.store.duplicate({ path: acme }, "acme-copy"), { status: "superseded" });
});
