// A reread of a finding or test case that is still on its way when the
// record changes here (an event, a bulk delete, this app's own write) must
// not put the older snapshot back: the record's latest change and the
// newest read win, whatever order the replies land in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { completenessOf, createLogbookStore } from "./createLogbookStore.js";
import { finding as makeFinding, retest as makeRetest, settleTimers } from "./logbookFixtures.js";

const F1 = "11111111-1111-1111-1111-111111111111";
const R1 = "33333333-3333-3333-3333-333333333333";
const R2 = "44444444-4444-4444-4444-444444444444";
const A1 = "55555555-5555-5555-5555-555555555555";

const finding = (fields) =>
  makeFinding(F1, { Title: "SQL injection", Severity: "High", WriteUp: "Before", CreatedAt: "2026-11-07T10:00:00Z", ...fields });

// A finding.updated event's fields: no links or artifacts.
const fieldsOf = (fields) => {
  const { Requests, Artifacts, ...rest } = finding(fields);
  return rest;
};

const artifact = (fields = {}) => ({ ID: A1, FindingID: F1, TestCaseID: null, Filename: "shot.png", MimeType: "image/png", ...fields });

// Every getFinding waits in `held` until the test answers it with a
// snapshot (`answer(i, record)`), so reads can overlap with changes.
function setup(findings) {
  const held = [];
  const api = {
    listFindings: async () => findings.map((f) => structuredClone(f)),
    listTestCases: async () => [],
    getFinding: () => new Promise((resolve) => held.push(resolve)),
    unlinkRequestFromFinding: async () => {},
    createFindingRetest: async (findingId, fields) =>
      makeRetest("rt-new", { FindingID: findingId, ...fields }),
    deleteFindingRetest: async () => {},
  };
  const { timers, flush, settle } = settleTimers();
  const store = createLogbookStore(api, timers);
  const answer = async (i, record) => {
    held[i](structuredClone(record));
    await flush();
  };
  const link = () => store.applyTrafficChanged({ change: "link", count: 1, selection: { ids: [R1] }, target: { kind: "finding", id: F1 } });
  const listed = () => get(store).findings.find((f) => f.ID === F1);
  return { store, held, settle, answer, link, listed };
}

test("a pair deleted by id while its finding's reread is on the way stays gone", async () => {
  const { store, held, settle, answer, link, listed } = setup([finding({ Requests: [R1] })]);
  await store.populate();

  link();
  await settle();
  assert.equal(held.length, 1, "the bulk link rereads the finding");
  store.applyTrafficChanged({ change: "delete", count: 1, selection: { ids: [R1] } });
  assert.deepEqual(listed().Requests, []);

  await answer(0, finding({ Requests: [R1] }));
  assert.deepEqual(listed().Requests, [], "the older snapshot does not bring the pair back");
  assert.equal(completenessOf("finding", listed()).items.find((i) => i.key === "Requests")?.done, false);

  // The superseded read asks again; the service now has no pair.
  await settle();
  assert.equal(held.length, 2, "a fresh read follows the superseded one");
  await answer(1, finding({ Requests: [] }));
  assert.deepEqual(listed().Requests, []);
});

test("a field update made while a reread is on the way survives the older snapshot", async () => {
  const { store, held, settle, answer, link, listed } = setup([finding()]);
  await store.populate();

  link();
  await settle();
  store.applyRecord("finding", fieldsOf({ WriteUp: "After" }));
  await answer(0, finding({ Requests: [R1], WriteUp: "Before" }));

  assert.equal(listed().WriteUp, "After");
  await settle();
  await answer(1, finding({ Requests: [R1], WriteUp: "After" }));
  assert.equal(listed().WriteUp, "After");
  assert.deepEqual(listed().Requests, [R1], "the fresh read brings the bulk link");
});

test("a link and an unlink event while a reread is on the way survive the older snapshot", async () => {
  const { store, held, settle, answer, link, listed } = setup([finding({ Requests: [R1] })]);
  await store.populate();

  link();
  await settle();
  store.applyLink("finding", F1, R2, true);
  store.applyLink("finding", F1, R1, false);
  await answer(0, finding({ Requests: [R1] }));

  assert.deepEqual(listed().Requests, [R2]);
});

test("artifacts added and removed while a reread is on the way survive the older snapshot", async () => {
  const kept = artifact({ ID: "66666666-6666-6666-6666-666666666666", Filename: "old.png" });
  const { store, held, settle, answer, link, listed } = setup([finding({ Artifacts: [kept] })]);
  await store.populate();

  link();
  await settle();
  store.applyArtifact(artifact());
  store.applyArtifactRemoved(kept.ID);
  await answer(0, finding({ Requests: [R1], Artifacts: [kept] }));

  assert.deepEqual(listed().Artifacts.map((a) => a.ID), [A1]);
});

test("of two rereads of a finding, the newer one's snapshot stands whatever order they land in", async () => {
  const { store, held, settle, answer, link, listed } = setup([finding()]);
  await store.populate();

  link();
  await settle();
  link();
  await settle();
  assert.equal(held.length, 2);
  await answer(1, finding({ Requests: [R1, R2] }));
  await answer(0, finding({ Requests: [R1] }));

  assert.deepEqual(listed().Requests, [R1, R2]);
});

test("a list read that lands after a record changed keeps the change and reads the record again", async () => {
  const { store, held, settle, answer, listed } = setup([finding({ Requests: [R1] })]);
  await store.populate();

  const listing = store.populate();
  store.applyTrafficChanged({ change: "delete", count: 1, selection: { ids: [R1] } });
  await listing;

  assert.deepEqual(listed().Requests, []);
  await settle();
  assert.equal(held.length, 1, "the changed record is read again");
  await answer(0, finding({ Requests: [] }));
  assert.deepEqual(listed().Requests, []);
});

test("a list read that lands after a record was deleted here leaves it gone", async () => {
  const { store, listed } = setup([finding()]);
  await store.populate();

  const listing = store.populate();
  store.applyDeleted("finding", F1);
  await listing;

  assert.equal(listed(), undefined);
});

test("this app's own unlink while a reread is on the way survives the older snapshot", async () => {
  const { store, held, settle, answer, link, listed } = setup([finding({ Requests: [R1] })]);
  await store.populate();

  link();
  await settle();
  await store.unlinkNow("finding", F1, R1);
  await answer(0, finding({ Requests: [R1] }));

  assert.deepEqual(listed().Requests, []);
});

test("retest changes while a reread is on the way survive the older snapshot", async () => {
  const rtOld = makeRetest("rt-old", { FindingID: F1, Status: "Vulnerable", Requests: [R1] });
  const { store, held, settle, answer, link, listed } = setup([finding({ Retests: [rtOld] })]);
  await store.populate();

  link();
  await settle();
  await store.createRetest(F1, { Status: "Fixed", Note: "Patched", TestedAt: "2026-11-10T10:00:00Z", Requests: [R2] });
  await store.deleteRetest(F1, "rt-old");
  await answer(0, finding({ Requests: [R1], Retests: [rtOld] }));

  assert.deepEqual(listed().Retests.map((r) => [r.ID, r.Status, r.Requests]), [["rt-new", "Fixed", [R2]]]);
  await settle();
  assert.equal(held.length, 2, "a fresh read follows the superseded one");
});

test("a retest pair deleted by id while a reread is on the way stays gone", async () => {
  const rt1 = makeRetest("rt1", { FindingID: F1, Status: "Partial", Requests: [R1] });
  const { store, held, settle, answer, link, listed } = setup([finding({ Requests: [], Retests: [rt1] })]);
  await store.populate();

  link();
  await settle();
  store.applyTrafficChanged({ change: "delete", count: 1, selection: { ids: [R1] } });
  assert.deepEqual(listed().Retests[0].Requests, []);

  await answer(0, finding({ Requests: [], Retests: [rt1] }));
  assert.deepEqual(listed().Retests[0].Requests, [], "the older snapshot does not bring the retest pair back");
});
