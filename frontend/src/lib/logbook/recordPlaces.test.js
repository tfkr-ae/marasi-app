import test from "node:test";
import assert from "node:assert/strict";
import {
  clickEdits,
  cvssOf,
  evidenceLayoutOf,
  fixOn,
  inChipRow,
  phoneTabOf,
  phoneTabsOf,
  readinessOf,
  requestsMissing,
  textTabOf,
  textTabsOf,
} from "./recordPlaces.js";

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
  assert.deepEqual(
    readinessOf("finding", { ...full, Retests: [] }),
    { ready: true, done: 4, total: 4, missing: [] },
    "zero retests never block Ready",
  );
  assert.deepEqual(
    readinessOf("finding", { ...full, Retests: [{ ID: "rt1", Status: "Vulnerable", Requests: [] }] }),
    { ready: true, done: 4, total: 4, missing: [] },
    "retests never change Ready or required counts",
  );
  assert.equal(readinessOf("testCase", testCase({ Note: "n" })).ready, true);
  assert.deepEqual(readinessOf("testCase", testCase()).missing, ["Note"]);
});

const tabsOf = (kind, record) => textTabsOf(kind, record).map(({ key, label, missing, editable }) => [key, label, missing, editable]);

test("a finding's text sits in Writeup | Treatment plan | Retests tabs, a missing one marked", () => {
  assert.deepEqual(tabsOf("finding", finding({ WriteUp: "x" })), [
    ["WriteUp", "Writeup", false, true],
    ["TreatmentPlan", "Treatment plan", true, true],
    ["Retests", "Retests", false, false],
  ]);
  assert.deepEqual(
    textTabsOf("finding", finding({ Retests: [{ ID: "rt1" }, { ID: "rt2" }] })).map((t) => [t.key, t.markdown, t.count]),
    [
      ["WriteUp", true, undefined],
      ["TreatmentPlan", true, undefined],
      ["Retests", false, 2],
    ],
  );
  assert.equal(textTabsOf("finding", finding())[2].count, 0);
});

test("a test case's text sits in Note | Description | Findings tabs; Description is read-only", () => {
  assert.deepEqual(tabsOf("testCase", testCase()), [
    ["Note", "Note", true, true],
    ["Description", "Description", false, false],
    ["Findings", "Findings", false, false],
  ]);
  assert.deepEqual(
    textTabsOf("testCase", testCase()).map((t) => [t.key, t.markdown]),
    [
      ["Note", true],
      ["Description", false],
      ["Findings", false],
    ],
  );
  assert.equal(textTabsOf("testCase", testCase({ Note: "n" }))[0].missing, false);
});

test("blank text counts as missing", () => {
  assert.equal(textTabsOf("finding", finding({ WriteUp: "  \n" }))[0].missing, true);
});

test("an item's place is its text tab, or none for chips, retests and the evidence", () => {
  assert.equal(textTabOf("finding", "WriteUp"), "WriteUp");
  assert.equal(textTabOf("finding", "TreatmentPlan"), "TreatmentPlan");
  assert.equal(textTabOf("finding", "Retests"), null);
  assert.equal(textTabOf("testCase", "Note"), "Note");
  assert.equal(textTabOf("finding", "CVSSVector"), null);
  assert.equal(textTabOf("finding", "Requests"), null);
  assert.equal(textTabOf("testCase", "Category"), null);
  assert.equal(textTabOf("finding", null), null);
});

test("a click on the text edits it, unless it ends a selection or lands on a button or interactive element", () => {
  assert.equal(clickEdits({ selection: "", onButton: false }), true);
  assert.equal(clickEdits({ selection: "steps to", onButton: false }), false);
  assert.equal(clickEdits({ selection: "", onButton: true }), false);
  assert.equal(clickEdits({ selection: "", onInteractive: true }), false);
});

test("a click inside a selection it didn't make edits: it ends no selection", () => {
  assert.equal(clickEdits({ selection: "steps to", selectionAtPress: "steps to", onButton: false }), true);
});

test("on a phone a finding reads Writeup | Evidence | Retests | Details, a test case Note | Evidence | Details", () => {
  const fTabs = phoneTabsOf("finding", finding({ Requests: [4, 5], Retests: [{ ID: "rt1" }] }));
  assert.deepEqual(
    fTabs.map((t) => t.label),
    ["Writeup", "Evidence", "Retests", "Details"],
  );
  assert.equal(fTabs[1].count, 2);
  assert.equal(fTabs[2].count, 1);
  assert.equal(phoneTabsOf("finding", finding())[2].count, 0);

  const tcTabs = phoneTabsOf("testCase", testCase({ Requests: [9] }));
  assert.deepEqual(
    tcTabs.map((t) => t.label),
    ["Note", "Evidence", "Details"],
  );
  assert.equal(tcTabs[1].count, 1);
});

test("Details carries a dot while required items are missing", () => {
  const dot = (kind, record) => phoneTabsOf(kind, record).find((t) => t.key === "details").dot;
  assert.equal(dot("finding", finding({ WriteUp: "x" })), true);
  assert.equal(dot("finding", finding({ WriteUp: "x", TreatmentPlan: "y", CVSSVector: "CVSS:3.1/AV:N", Requests: [1] })), false);
  assert.equal(dot("testCase", testCase({ Note: "n" })), false);
});

test("an item's inline fix shows on the phone tab that holds it", () => {
  assert.equal(phoneTabOf("WriteUp"), "text");
  assert.equal(phoneTabOf("TreatmentPlan"), "text");
  assert.equal(phoneTabOf("Note"), "text");
  assert.equal(phoneTabOf("Requests"), "evidence");
  assert.equal(phoneTabOf("Retests"), "retests");
  assert.equal(phoneTabOf("CVSSVector"), "details");
  assert.equal(phoneTabOf("TestCaseID"), "details");
  assert.equal(phoneTabOf("Category"), "details");
  assert.equal(phoneTabOf(null), null);
});

test("the phone's tabs are named by one key each, in order", () => {
  assert.deepEqual(
    phoneTabsOf("finding", finding()).map((t) => t.key),
    ["text", "evidence", "retests", "details"],
  );
  assert.deepEqual(
    phoneTabsOf("testCase", testCase()).map((t) => t.key),
    ["text", "evidence", "details"],
  );
});

test("the open fix belongs to a record only when its kind and id match", () => {
  const fix = { kind: "finding", id: "1", item: "WriteUp" };
  assert.equal(fixOn(fix, "finding", finding({ ID: 1 })), fix, "ids compare as text");
  assert.equal(fixOn(fix, "finding", finding({ ID: 2 })), null);
  assert.equal(fixOn(fix, "testCase", testCase({ ID: 1 })), null);
  assert.equal(fixOn(null, "finding", finding()), null);
});

test("the CVSS score shows to one decimal with the vector after its version", () => {
  assert.deepEqual(cvssOf(finding({ CVSSScore: 7, CVSSVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N" })), {
    score: "7.0",
    vector: "AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N",
  });
  assert.equal(cvssOf(finding({ CVSSScore: 0, CVSSVector: "  " })), null, "no vector, no score");
});

test("the evidence list is 340px full screen, 300px past 1000px wide, else 240px", () => {
  assert.equal(evidenceLayoutOf({ full: true, width: 500 }).listWidth, 340);
  assert.equal(evidenceLayoutOf({ width: 1001 }).listWidth, 300);
  assert.equal(evidenceLayoutOf({ width: 1000 }).listWidth, 240);
});

test("on mobile under 560px wide the evidence list stacks above the viewer, except full screen", () => {
  assert.equal(evidenceLayoutOf({ mobile: true, width: 559 }).layout, "stack");
  assert.equal(evidenceLayoutOf({ mobile: true, width: 560 }).layout, "split");
  assert.equal(evidenceLayoutOf({ mobile: true, full: true, width: 400 }).layout, "split");
  assert.equal(evidenceLayoutOf({ mobile: false, width: 400 }).layout, "split", "a narrow desktop window keeps the split");
});
