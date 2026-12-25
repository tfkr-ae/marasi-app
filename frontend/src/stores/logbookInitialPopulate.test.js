// The first read of the lists can still be on its way when a bulk link
// rereads one of its records. Whichever reply lands first, a record the
// service returns joins the list, unless it was deleted after that read
// started.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createLogbookStore } from "./createLogbookStore.js";
import { finding as makeFinding, settleTimers, testCase as makeTestCase } from "./logbookFixtures.js";

const F1 = "11111111-1111-1111-1111-111111111111";
const T1 = "77777777-7777-7777-7777-777777777777";
const R1 = "33333333-3333-3333-3333-333333333333";

const finding = (fields) => makeFinding(F1, { Title: "SQL injection", Severity: "High", CreatedAt: "2026-11-07T10:00:00Z", ...fields });
const testCase = (fields) => makeTestCase(T1, { Title: "Login bypass", CreatedAt: "2026-11-07T10:00:00Z", ...fields });

// Every list and record read waits until the test answers it.
function setup() {
  const held = { findings: [], testCases: [], finding: [], testCase: [] };
  const hold = (queue) => () => new Promise((resolve) => queue.push(resolve));
  const api = {
    listFindings: hold(held.findings),
    listTestCases: hold(held.testCases),
    getFinding: hold(held.finding),
    getTestCase: hold(held.testCase),
  };
  const { timers, flush, settle } = settleTimers();
  const store = createLogbookStore(api, timers);
  const answer = async (queue, value) => {
    queue.shift()(structuredClone(value));
    await flush();
  };
  // The lists' reply: both lists answered.
  const lists = async ({ findings = [], testCases = [] }) => {
    held.findings.shift()(structuredClone(findings));
    held.testCases.shift()(structuredClone(testCases));
    await flush();
  };
  const link = (kind, id) => store.applyTrafficChanged({ change: "link", count: 1, selection: { ids: [R1] }, target: { kind, id } });
  return { store, held, settle, answer, lists, link };
}

const findingOf = (store, id = F1) => get(store).findings.find((f) => f.ID === id);
const testCaseOf = (store, id = T1) => get(store).testCases.find((t) => t.ID === id);

const kinds = [
  ["finding", "finding", F1, finding, "findings", findingOf],
  ["testCase", "test_case", T1, testCase, "testCases", testCaseOf],
];

for (const [kind, targetKind, id, build, listKey, recordOf] of kinds) {
  const label = kind === "finding" ? "finding" : "test case";
  for (const order of ["list first", "record first"]) {
    const deliver = async (lists, answer, held) => {
      const stepList = () => lists({ [listKey]: [build()] });
      const stepRecord = () => answer(held[kind], build({ Requests: [R1] }));
      if (order === "list first") {
        await stepList();
        await stepRecord();
      } else {
        await stepRecord();
        await stepList();
      }
    };

    test(`a ${label} linked during the first list read is listed with the record's data (${order})`, async () => {
      const { store, held, settle, answer, lists, link } = setup();
      const populating = store.populate();
      link(targetKind, id);
      await settle();
      assert.equal(held[kind].length, 1, `the bulk link rereads the ${label}`);

      await deliver(lists, answer, held);
      await populating;

      assert.deepEqual(recordOf(store)?.Requests, [R1]);
    });

    test(`a ${label} deleted while the first reads are on the way stays gone (${order})`, async () => {
      const { store, held, settle, answer, lists, link } = setup();
      const populating = store.populate();
      link(targetKind, id);
      await settle();
      store.applyDeleted(kind, id);

      await deliver(lists, answer, held);
      await populating;

      assert.equal(recordOf(store), undefined);
      await settle();
      assert.equal(held[kind].length, 0, "a deleted record is not read again");
    });
  }
}

test("a record deleted here stays gone when a list read that started earlier returns it", async () => {
  const { store, held, answer, lists } = setup();
  const first = store.populate();
  await lists({ findings: [finding()] });
  await first;

  const again = store.populate();
  const reloading = store.reload("finding", F1);
  store.applyDeleted("finding", F1);
  await answer(held.finding, finding());
  await reloading;
  await lists({ findings: [finding()] });
  await again;

  assert.equal(findingOf(store), undefined);
});
