// Projects' rename, duplicate and delete flows (projectActions.js), over a
// fake project store: what each says, re-lists and selects.
import { test } from "node:test";
import assert from "node:assert/strict";
import { backStep, createProjectActions } from "./projectActions.js";
import { serviceError, superseded } from "../lib/service/errors.js";

const row = (name, dir = "/p") => ({ key: `${dir}/${name}.marasi`, project: { name, path: `${dir}/${name}.marasi` } });
const acme = row("acme");

const refusal = (code, message) => serviceError({ method: "POST", path: "/project/x", status: 409, body: { error: code, message } });

// Actions over a store whose calls answer `answers[method](...)`, logging
// what the component would see.
function setup(answers = {}) {
  const log = [];
  const store = {
    rename: async (target, name) => (answers.rename ?? ((t, n) => ({ status: "renamed", name: n, path: `/p/${n}.marasi` })))(target, name),
    duplicate: async (target, name) => (answers.duplicate ?? ((t, n) => ({ status: "duplicated", name: n, path: `/p/${n}.marasi` })))(target, name),
    remove: async (target) => (answers.remove ?? ((t) => ({ status: "deleted", name: "acme", path: t.path })))(target),
  };
  const actions = createProjectActions({
    store,
    list: async () => log.push("list"),
    done: (message) => log.push(`done ${message}`),
    failed: (message) => log.push(`failed ${message}`),
    busy: (key) => log.push(`busy ${key}`),
    select: (key) => log.push(`select ${key}`),
  });
  return { actions, log };
}

test("a rename selects the renamed project, says so and lists again", async () => {
  const { actions, log } = setup();
  assert.equal(await actions.rename(acme, "beta"), "/p/beta.marasi");
  assert.deepEqual(log, ["busy /p/acme.marasi", "select /p/beta.marasi", "done Renamed to beta", "list", "busy null"]);
});

test("a duplicate takes the first free -copy name in its folder and selects the copy", async () => {
  let sent;
  const { actions, log } = setup({ duplicate: (t, n) => ((sent = [t, n]), { status: "duplicated", name: n, path: `/p/${n}.marasi` }) });
  const projects = [acme.project, row("acme-copy").project, row("acme-copy-2", "/work").project];
  assert.equal(await actions.duplicate(acme, projects), "/p/acme-copy-2.marasi");
  assert.deepEqual(sent, [{ path: "/p/acme.marasi" }, "acme-copy-2"]);
  assert.deepEqual(log, ["busy /p/acme.marasi", "select /p/acme-copy-2.marasi", "done Duplicated as acme-copy-2", "list", "busy null"]);
});

test("a delete says so and lists again", async () => {
  const { actions, log } = setup();
  assert.equal(await actions.remove(acme), "/p/acme.marasi");
  assert.deepEqual(log, ["busy /p/acme.marasi", "done Deleted acme", "list", "busy null"]);
});

test("a refusal shows the service's message, or the action's own", async () => {
  const { actions, log } = setup({
    rename: () => {
      throw refusal("project_name_taken", "beta already exists");
    },
    remove: () => {
      throw new Error("boom");
    },
  });
  assert.equal(await actions.rename(acme, "beta"), null);
  assert.equal(await actions.remove(acme), null);
  assert.deepEqual(log, ["busy /p/acme.marasi", "failed beta already exists", "busy null", "busy /p/acme.marasi", "failed Couldn't delete acme", "busy null"]);
});

test("a project gone or changed underneath lists again after the refusal", async () => {
  for (const code of ["project_not_found", "project_changed"]) {
    const { actions, log } = setup({
      duplicate: () => {
        throw refusal(code, "");
      },
    });
    await actions.duplicate(acme, [acme.project]);
    assert.deepEqual(log, ["busy /p/acme.marasi", "failed Couldn't duplicate acme", "list", "busy null"], code);
  }
});

test("a superseded action (the connection moved) says nothing and lists nothing", async () => {
  const { actions, log } = setup({ rename: () => ({ status: "superseded" }), remove: () => Promise.reject(superseded("POST /project/delete")) });
  assert.equal(await actions.rename(acme, "beta"), null);
  assert.equal(await actions.remove(acme), null);
  assert.deepEqual(log, ["busy /p/acme.marasi", "busy null", "busy /p/acme.marasi", "busy null"]);
});

test("one action runs at a time", async () => {
  let finish;
  const { actions, log } = setup({ remove: (t) => new Promise((resolve) => (finish = () => resolve({ status: "deleted", name: "acme", path: t.path }))) });
  const first = actions.remove(acme);
  assert.equal(actions.busy, true);
  assert.equal(await actions.rename(acme, "beta"), null, "refused while the delete runs");
  finish();
  await first;
  assert.equal(actions.busy, false);
  assert.deepEqual(log, ["busy /p/acme.marasi", "done Deleted acme", "list", "busy null"]);
});

test("Escape and Back undo one step: the sheet's delete confirm, the sheet, a row edit, then Projects", () => {
  assert.equal(backStep({ sheet: true, confirming: true }), "keep");
  assert.equal(backStep({ sheet: true }), "sheet");
  assert.equal(backStep({ renaming: true }), "edit");
  assert.equal(backStep({ deleting: true }), "edit");
  assert.equal(backStep({}), null);
});
