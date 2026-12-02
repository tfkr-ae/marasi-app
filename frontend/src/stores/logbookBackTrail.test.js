// The Logbook store's Back trail: following a link out of a record (a
// finding's test case, or one of a test case's findings) and coming back
// the same way, over a fake bindings API.
import { test } from "node:test";
import assert from "node:assert/strict";
import { get } from "svelte/store";
import { createLogbookStore } from "./createLogbookStore.js";

const finding = (id, fields = {}) => ({
  ID: id,
  Title: `Finding ${id}`,
  Severity: "Medium",
  CVSSScore: 0,
  CVSSVector: "",
  WriteUp: "",
  TreatmentPlan: "",
  Requests: [],
  TestCaseID: null,
  Artifacts: [],
  ...fields,
});

const testCase = (id, fields = {}) => ({
  ID: id,
  Title: `Test case ${id}`,
  Description: "",
  Category: "",
  Tags: [],
  Note: "",
  Requests: [],
  Artifacts: [],
  ...fields,
});

function fakeApi({ findings = [], testCases = [] } = {}) {
  const calls = [];
  const call =
    (name, result = () => undefined) =>
    async (...args) => {
      calls.push([name, ...args]);
      return result(...args);
    };
  return {
    calls,
    listFindings: call("listFindings", () => findings.map((f) => ({ ...f }))),
    listTestCases: call("listTestCases", () => testCases.map((t) => ({ ...t }))),
  };
}

// f1 and f2 name test case t1.
async function loaded() {
  const api = fakeApi({
    findings: [finding("f1", { TestCaseID: "t1" }), finding("f2", { TestCaseID: "t1" }), finding("f3")],
    testCases: [testCase("t1")],
  });
  const store = createLogbookStore(api);
  await store.populate();
  api.calls.length = 0;
  return { api, store };
}

const opened = (store) => {
  const open = get(store).open;
  return open && `${open.kind}:${open.id}`;
};

test("Back after following a finding's test case reopens the finding, then shows the list", async () => {
  const { api, store } = await loaded();
  store.open("finding", "f1");
  store.openLinked("testCase", "t1");
  assert.equal(opened(store), "testCase:t1");
  store.back();
  assert.equal(opened(store), "finding:f1");
  store.back();
  assert.equal(opened(store), null);
  assert.deepEqual(api.calls, []);
});

test("Back returns through a chain of links in reverse order", async () => {
  const { store } = await loaded();
  store.open("finding", "f1");
  store.openLinked("testCase", "t1");
  store.openLinked("finding", "f2");
  store.back();
  assert.equal(opened(store), "testCase:t1");
  store.back();
  assert.equal(opened(store), "finding:f1");
  store.back();
  assert.equal(opened(store), null);
});

test("Back with an empty trail closes to the list", async () => {
  const { store } = await loaded();
  store.open("finding", "f1");
  store.back();
  assert.equal(opened(store), null);
});

for (const [name, leave] of [
  ["opening from the outline or summary", (store) => store.open("finding", "f3")],
  ["Next", (store) => store.openNext()],
  ["Previous", (store) => store.openPrevious()],
]) {
  test(`${name} starts the trail over`, async () => {
    const { store } = await loaded();
    store.open("finding", "f1");
    store.openLinked("testCase", "t1");
    leave(store);
    assert.notEqual(opened(store), null);
    assert.deepEqual(get(store).trail, []);
    store.back();
    assert.equal(opened(store), null);
  });
}

for (const [name, leave] of [
  ["a filter change", (store) => store.setQuery("Finding")],
  ["closing", (store) => store.close()],
]) {
  test(`${name} closes the record and clears the trail`, async () => {
    const { store } = await loaded();
    store.open("finding", "f1");
    store.openLinked("testCase", "t1");
    leave(store);
    assert.equal(opened(store), null);
    assert.deepEqual(get(store).trail, []);
  });
}

test("Back skips a record on the trail that was deleted elsewhere", async () => {
  const { store } = await loaded();
  store.open("finding", "f1");
  store.openLinked("testCase", "t1");
  store.openLinked("finding", "f2");
  store.applyDeleted("testCase", "t1");
  store.back();
  assert.equal(opened(store), "finding:f1");
});

test("Back closes to the list when every record on the trail was deleted", async () => {
  const { store } = await loaded();
  store.open("finding", "f1");
  store.openLinked("testCase", "t1");
  store.applyDeleted("finding", "f1");
  store.back();
  assert.equal(opened(store), null);
  assert.deepEqual(get(store).trail, []);
});

test("the open record deleted elsewhere closes to the list and clears the trail", async () => {
  const { store } = await loaded();
  store.open("finding", "f1");
  store.openLinked("testCase", "t1");
  store.applyDeleted("testCase", "t1");
  assert.equal(opened(store), null);
  assert.deepEqual(get(store).trail, []);
});

test("Back with an inline fix that has input asks first; Keep editing stays, Discard goes back", async () => {
  const { store } = await loaded();
  store.open("finding", "f1");
  store.openLinked("testCase", "t1");
  store.updateFix({ Note: "half written" });
  assert.equal(store.back(), false);
  assert.equal(get(store).fix.leaving, true);
  store.keepFix();
  assert.equal(opened(store), "testCase:t1");
  assert.equal(get(store).fix.draft.Note, "half written");
  store.back();
  store.discardFix();
  assert.equal(opened(store), "finding:f1");
  assert.deepEqual(get(store).trail, []);
});

test("following a link with an inline fix that has input asks first", async () => {
  const { store } = await loaded();
  store.open("finding", "f1");
  store.updateFix({ CVSSVector: "CVSS:3.1/AV:N" });
  assert.equal(store.openLinked("testCase", "t1"), false);
  store.discardFix();
  assert.equal(opened(store), "testCase:t1");
  store.back();
  assert.equal(opened(store), "finding:f1");
});
