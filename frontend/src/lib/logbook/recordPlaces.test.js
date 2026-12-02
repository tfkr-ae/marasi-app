import test from "node:test";
import assert from "node:assert/strict";
import { checklistOf, inChipRow, readinessOf, requestsMissing } from "./recordPlaces.js";

const finding = (patch = {}) => ({
  ID: 1,
  Title: "XSS",
  WriteUp: "",
  CVSSVector: "",
  CVSSScore: 0,
  TreatmentPlan: "",
  Requests: [],
  TestCaseID: null,
  ...patch,
});
const testCase = (patch = {}) => ({ ID: 2, Title: "Login", Note: "", Category: "", Requests: [], ...patch });

test("a finding with no linked requests shows Requests missing", () => {
  assert.equal(requestsMissing("finding", finding()), true);
  assert.equal(requestsMissing("finding", finding({ Requests: [5] })), false);
});

test("a test case never shows Requests missing: its requests are optional", () => {
  assert.equal(requestsMissing("testCase", testCase()), false);
});

test("the checklist no longer lists Linked requests", () => {
  for (const [kind, record] of [["finding", finding()], ["testCase", testCase()]]) {
    const keys = checklistOf(kind, record).groups.flatMap(([, items]) => items.map((item) => item.key));
    assert.ok(!keys.includes("Requests"), `${kind}: ${keys}`);
  }
});

test("the required count still counts linked requests", () => {
  assert.deepEqual(
    (({ done, total }) => ({ done, total }))(checklistOf("finding", finding({ WriteUp: "x" }))),
    { done: 1, total: 4 },
  );
  assert.equal(checklistOf("finding", finding({ WriteUp: "x", Requests: [5] })).done, 2);
});

const keysOf = (kind, record) => checklistOf(kind, record).groups.flatMap(([, items]) => items.map((item) => item.key));

test("the checklist leaves CVSS score, Test case and Category to the chip row, and has no Optional group", () => {
  assert.deepEqual(keysOf("finding", finding()), ["WriteUp", "TreatmentPlan"]);
  assert.deepEqual(keysOf("testCase", testCase()), ["Note"]);
  for (const [kind, record] of [["finding", finding()], ["testCase", testCase()]]) {
    assert.deepEqual(checklistOf(kind, record).groups.map(([group]) => group), ["Required"]);
  }
});

test("the chip row holds the CVSS score, the test case and the category", () => {
  assert.equal(inChipRow("CVSSVector"), true);
  assert.equal(inChipRow("TestCaseID"), true);
  assert.equal(inChipRow("Category"), true);
  assert.equal(inChipRow("WriteUp"), false);
  assert.equal(inChipRow("Requests"), false);
  assert.equal(inChipRow(null), false);
});

test("the readiness chip names the missing required items, linked requests included", () => {
  assert.deepEqual(readinessOf("finding", finding({ WriteUp: "x" })), {
    ready: false,
    done: 1,
    total: 4,
    missing: ["CVSS score", "Treatment plan", "Linked requests"],
  });
});

test("a record with every required item reads Ready", () => {
  const full = finding({ WriteUp: "x", CVSSVector: "CVSS:3.1/AV:N", CVSSScore: 5, TreatmentPlan: "y", Requests: [5] });
  assert.deepEqual(readinessOf("finding", full), { ready: true, done: 4, total: 4, missing: [] });
  assert.equal(readinessOf("testCase", testCase({ Note: "n" })).ready, true);
  assert.deepEqual(readinessOf("testCase", testCase()).missing, ["Note"]);
});
