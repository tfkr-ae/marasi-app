import test from "node:test";
import assert from "node:assert/strict";
import { clickEdits, inChipRow, readinessOf, requestsMissing, textTabOf, textTabsOf } from "./recordPlaces.js";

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

const tabsOf = (kind, record) => textTabsOf(kind, record).map(({ key, label, missing, editable }) => [key, label, missing, editable]);

test("a finding's text sits in Writeup | Treatment plan tabs, a missing one marked", () => {
  assert.deepEqual(tabsOf("finding", finding({ WriteUp: "x" })), [
    ["WriteUp", "Writeup", false, true],
    ["TreatmentPlan", "Treatment plan", true, true],
  ]);
});

test("a test case's text sits in Note | Description | Findings tabs; Description is read-only", () => {
  assert.deepEqual(tabsOf("testCase", testCase()), [
    ["Note", "Note", true, true],
    ["Description", "Description", false, false],
    ["Findings", "Findings", false, false],
  ]);
  assert.equal(textTabsOf("testCase", testCase({ Note: "n" }))[0].missing, false);
});

test("blank text counts as missing", () => {
  assert.equal(textTabsOf("finding", finding({ WriteUp: "  \n" }))[0].missing, true);
});

test("an item's place is its text tab, or none for chips and the evidence", () => {
  assert.equal(textTabOf("finding", "WriteUp"), "WriteUp");
  assert.equal(textTabOf("finding", "TreatmentPlan"), "TreatmentPlan");
  assert.equal(textTabOf("testCase", "Note"), "Note");
  assert.equal(textTabOf("finding", "CVSSVector"), null);
  assert.equal(textTabOf("finding", "Requests"), null);
  assert.equal(textTabOf("testCase", "Category"), null);
  assert.equal(textTabOf("finding", null), null);
});

test("a click on the text edits it, unless it ends a selection or lands on a button", () => {
  assert.equal(clickEdits({ selection: "", onButton: false }), true);
  assert.equal(clickEdits({ selection: "steps to", onButton: false }), false);
  assert.equal(clickEdits({ selection: "", onButton: true }), false);
});

test("a click inside a selection it didn't make edits: it ends no selection", () => {
  assert.equal(clickEdits({ selection: "steps to", selectionAtPress: "steps to", onButton: false }), true);
  assert.equal(clickEdits({ selection: "steps to", selectionAtPress: "", onButton: false }), false);
});
