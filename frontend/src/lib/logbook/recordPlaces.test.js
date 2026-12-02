import test from "node:test";
import assert from "node:assert/strict";
import { checklistOf, requestsMissing } from "./recordPlaces.js";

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
