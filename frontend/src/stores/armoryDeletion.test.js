// Deleting an Armory run or template with the requests it sent, through
// createArmoryStore over a fake service client that keeps runs and pairs as
// Marasi does: a deleted pair leaves its run's progress.entries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { isSuperseded } from "../lib/service/errors.js";
import { createArmoryApi } from "./armoryApi.js";
import { createArmoryStore } from "./createArmoryStore.js";
import { fakeServiceClient } from "./fakeServiceClient.js";

const T1 = "t1";
const REFUSED = { status: 409, body: { error: "launch_pending", request_ids: ["p1"] } };
const BROKEN = { status: 500, body: { error: "internal" } };

// `sent` maps each run of T1 to the pairs it sent; ids sort in capture order.
async function setup(sent, { open } = {}) {
  const runs = Object.fromEntries(Object.keys(sent).map((id) => [id, "complete"]));
  const newest = () => Object.values(sent).flat().sort().at(-1);
  const runBody = (id) => ({
    id,
    template_id: T1,
    status: runs[id],
    attack_type: "harpoon",
    max_concurrent: 1,
    created_at: "2026-12-30T10:00:00Z",
    progress: { entries: sent[id].length, failed_attempts: 0 },
  });
  const runOf = (query) => query.match(/armory_run_id = "(\w+)"/)[1];
  const routes = {
    "GET /armory/template": { items: [{ id: T1 }] },
    [`GET /armory/template/${T1}`]: { id: T1, name: "Login", raw_template: "GET / HTTP/1.1" },
    [`GET /armory/template/${T1}/run`]: () => ({ items: Object.keys(runs).map(runBody) }),
    "GET /armory/run": { items: [] },
    "GET /wordlist": { items: [] },
    "GET /traffic": ({ q }) => ({
      items: sent[runOf(q)].map((id) => ({ id, method: "GET", host: "acme.test", path: "/", metadata: {} })),
      as_of: newest() ?? null,
    }),
    "POST /traffic/bulk/delete": (_, { selection }) => {
      assert.deepEqual(selection.exclusion, [], "whatever the Ledger hides");
      const id = runOf(selection.query);
      const before = sent[id].length;
      sent[id] = sent[id].filter((pair) => pair > selection.as_of);
      return { count: before - sent[id].length };
    },
    [`DELETE /armory/template/${T1}`]: {},
  };
  const addRun = (id, pairs, status = "complete") => {
    runs[id] = status;
    sent[id] = pairs;
    routes[`GET /armory/run/${id}`] = () => runBody(id);
    routes[`GET /armory/run/${id}/failed-attempts`] = { items: [] };
    routes[`DELETE /armory/run/${id}`] = {};
  };
  for (const id of Object.keys(sent)) addRun(id, sent[id]);

  const client = fakeServiceClient(routes);
  const store = createArmoryStore(createArmoryApi(client));
  await store.populate();
  await store.loadRuns(T1);
  if (open) {
    await store.runTraffic.open(open);
    store.runTraffic.clickPair(sent[open][0]);
  }
  const requests = {
    countRequests: async ({ query, as_of }) => ({
      count: sent[runOf(query)].filter((pair) => pair <= as_of).length,
      capped: false,
      evidence: 0,
    }),
    deleteRequests: async (selection) => (await client.post("/traffic/bulk/delete", { selection })).count,
  };
  return {
    store, client, routes, runs, sent, addRun, requests,
    plan: (kind, id) => store.planDelete(kind, id, requests),
    writes: () => client.calls.filter(({ method }) => method !== "GET").map(({ method, path }) => `${method} ${path}`),
    shown: () => (get(store).runsByTemplate[T1] ?? []).map((run) => run.ID),
  };
}

const BULK = "POST /traffic/bulk/delete";
const code = (outcome) => [outcome.error?.code, outcome.deleted];

test("a confirmed run goes after every request it sent, whatever its traffic shows", async () => {
  const { store, sent, plan, writes, shown } = await setup({ r1: ["p1", "p2"], r2: ["p3"] }, { open: "r1" });
  await store.runTraffic.filterGrpcStatus("error");
  const planned = await plan("run", "r1");
  assert.deepEqual(planned.counts, [{ count: 2, capped: false, evidence: 0 }]);
  assert.deepEqual(writes(), [], "nothing goes before Confirm");

  assert.deepEqual(await planned.confirm(), { error: null, deleted: 2 });
  assert.deepEqual(writes(), [BULK, "DELETE /armory/run/r1"]);
  assert.deepEqual(sent, { r1: [], r2: ["p3"] });
  assert.deepEqual(shown(), ["r2"]);
});

test("a confirmed template goes after the requests of every run it has, listed or not", async () => {
  const { store, addRun, sent, plan, writes } = await setup({ r1: ["p1"], r2: [] });
  addRun("r3", ["p2", "p3"]);
  const planned = await plan("template", T1);
  assert.deepEqual(planned.counts.map(({ count }) => count), [1, 0, 2]);
  assert.deepEqual(await planned.confirm(), { error: null, deleted: 3 });
  assert.deepEqual(writes(), [BULK, BULK, BULK, `DELETE /armory/template/${T1}`]);
  assert.deepEqual(sent, { r1: [], r2: [], r3: [] });
  assert.deepEqual(get(store).templates, []);
});

test("a run goes in a project with no requests at all", async () => {
  const { plan, writes } = await setup({ r1: [] });
  const planned = await plan("run", "r1");
  assert.deepEqual(planned.counts, [{ count: 0, capped: false, evidence: 0 }]);
  assert.deepEqual(await planned.confirm(), { error: null, deleted: 0 });
  assert.deepEqual(writes(), ["DELETE /armory/run/r1"]);
});

test("what changed while the dialog was open deletes nothing", async () => {
  const run = await setup({ r1: ["p1"] });
  const plannedRun = await run.plan("run", "r1");
  run.sent.r1.push("p2");
  assert.deepEqual(code(await plannedRun.confirm()), ["runs_changed", 0]);
  assert.deepEqual(run.writes(), []);

  const template = await setup({ r1: ["p1"] });
  const plannedTemplate = await template.plan("template", T1);
  template.addRun("r2", ["p2"]);
  assert.deepEqual(code(await plannedTemplate.confirm()), ["runs_changed", 0]);
  assert.deepEqual(template.writes(), []);
  assert.deepEqual(template.shown(), ["r1", "r2"], "the page shows what changed");
});

test("a request sent as the delete runs stays, with its run", async () => {
  const { routes, sent, plan, writes } = await setup({ r1: ["p1"] });
  const planned = await plan("run", "r1");
  const bulkDelete = routes[BULK];
  routes[BULK] = (query, body) => {
    sent.r1.push("p2");
    return bulkDelete(query, body);
  };
  assert.deepEqual(code(await planned.confirm()), ["runs_changed", 1]);
  assert.deepEqual(sent.r1, ["p2"]);
  assert.deepEqual(writes(), [BULK]);
});

test("an active run refuses before anything is asked", async () => {
  const { store, runs, plan, writes } = await setup({ r1: ["p1"], r2: ["p2"] });
  runs.r2 = "paused";
  await assert.rejects(plan("run", "r2"), (err) => err.code === "run_active");
  await assert.rejects(plan("template", T1), (err) => err.code === "template_has_active_run");
  assert.deepEqual(writes(), []);
  assert.equal(get(store).runsByTemplate[T1].find((run) => run.ID === "r2").Status, "paused");
});

test("a run that becomes active partway through a template's delete keeps its requests", async () => {
  const { routes, runs, sent, plan, writes } = await setup({ r1: ["p1"], r2: ["p2"] });
  const planned = await plan("template", T1);
  const bulkDelete = routes[BULK];
  routes[BULK] = (query, body) => {
    runs.r2 = "in_progress";
    return bulkDelete(query, body);
  };
  assert.deepEqual(code(await planned.confirm()), ["template_has_active_run", 1]);
  assert.deepEqual(sent, { r1: [], r2: ["p2"] });
  assert.deepEqual(writes(), [BULK]);
});

for (const [kind, id, route, refusal] of [
  ["run", "r1", "DELETE /armory/run/r1", "run_active"],
  ["template", T1, `DELETE /armory/template/${T1}`, "template_has_active_run"],
]) {
  test(`a ${kind} Marasi itself refuses with ${refusal} stays and is read again`, async () => {
    const { store, routes, runs, plan } = await setup({ r1: ["p1"] });
    const planned = await plan(kind, id);
    routes[route] = () => {
      runs.r1 = "in_progress";
      return { status: 409, body: { error: refusal } };
    };
    assert.deepEqual(code(await planned.confirm()), [refusal, 1]);
    assert.equal(get(store).runsByTemplate[T1][0].Status, "in_progress");
  });
}

test("a template whose requests fail partway stays, drops the rows that went, and deleting it again finishes", async () => {
  const { store, routes, plan, writes, shown } = await setup({ r1: ["p1"], r2: ["p2"] }, { open: "r1" });
  const bulkDelete = routes[BULK];
  routes[BULK] = (query, body) => (body.selection.query.includes("r2") ? REFUSED : bulkDelete(query, body));
  const outcome = await (await plan("template", T1)).confirm();
  assert.deepEqual(code(outcome), ["launch_pending", 1]);
  assert.equal(outcome.requestsFailed, true);
  assert.deepEqual(writes(), [BULK, BULK]);
  assert.deepEqual(shown(), ["r1", "r2"]);
  assert.deepEqual(get(store.runTraffic).list.rows, []);
  assert.equal(get(store.runTraffic).openId, null, "the drawer closes");

  routes[BULK] = bulkDelete;
  assert.deepEqual(await (await plan("template", T1)).confirm(), { error: null, deleted: 1 });
  assert.deepEqual(get(store).templates, []);
});

test("a run that fails to go after its requests can be deleted again", async () => {
  const { routes, plan, shown } = await setup({ r1: ["p1"] });
  routes["DELETE /armory/run/r1"] = BROKEN;
  const outcome = await (await plan("run", "r1")).confirm();
  assert.deepEqual([outcome.error.status, outcome.deleted, outcome.requestsFailed], [500, 1, false]);
  assert.deepEqual(shown(), ["r1"]);
  routes["DELETE /armory/run/r1"] = {};
  assert.deepEqual(await (await plan("run", "r1")).confirm(), { error: null, deleted: 0 });
  assert.deepEqual(shown(), []);
});

for (const [change, leave] of [
  ["project", ({ store }) => store.clear()],
  ["connection", ({ client }) => client.leave()],
]) {
  test(`a delete is superseded once the ${change} changes, while it is counted or asked`, async () => {
    const all = await setup({ r1: ["p1"] });
    const planned = await all.plan("template", T1);
    const { countRequests } = all.requests;
    for (const [kind, id] of [["run", "r1"], ["template", T1]]) {
      all.requests.countRequests = (selection) => {
        leave(all);
        return countRequests(selection);
      };
      await assert.rejects(all.plan(kind, id), isSuperseded);
    }
    assert.equal(isSuperseded((await planned.confirm()).error), true);
    assert.deepEqual(all.writes(), []);
  });
}

test("a run or template deleted elsewhere while it was counted isn't asked about", async () => {
  const all = await setup({ r1: ["p1"] });
  const { countRequests } = all.requests;
  const during = (event) => {
    all.requests.countRequests = (selection) => (event(), countRequests(selection));
  };
  during(() => all.store.onRunDeleted({ id: "r1" }));
  assert.equal(await all.plan("run", "r1"), null);
  during(() => all.store.onTemplateDeleted({ id: T1 }));
  assert.equal(await all.plan("template", T1), null);
});
