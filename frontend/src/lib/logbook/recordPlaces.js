// Where a record's items show in the record view. Linked requests live in
// the evidence's tab row (Requests missing, Link); the CVSS score, a
// finding's test case and a test case's category are chips under the
// header (RecordChips); the texts are tabs (RecordTexts). Every required item,
// wherever it shows, counts toward the chip row's Ready or n/m required.
import { completenessOf } from "../../stores/createLogbookStore.js";

const IN_EVIDENCE = "Requests";
const IN_CHIPS = new Set(["CVSSVector", "TestCaseID", "Category"]);

/** Whether the evidence's tab row flags Requests missing: a required item not done. */
export function requestsMissing(kind, record) {
  const item = completenessOf(kind, record).items.find((i) => i.key === IN_EVIDENCE);
  return !!item && item.required && !item.done;
}

/** Whether an item's inline fix opens under the chip row. */
export function inChipRow(key) {
  return IN_CHIPS.has(key);
}

/** The readiness chip: Ready, or `done`/`total` required with the `missing` labels. */
export function readinessOf(kind, record) {
  const completeness = completenessOf(kind, record);
  const missing = completeness.items.filter((item) => item.required && !item.done).map((item) => item.label);
  return { ready: completeness.status === "done", done: completeness.done, total: completeness.total, missing };
}

// The text tabs per kind, [key, label]. Writeup, Treatment plan and Note
// are inline fix items; a test case's Description and Findings are read
// here and changed elsewhere (Edit, the finding).
const TEXT_TABS = {
  finding: [
    ["WriteUp", "Writeup"],
    ["TreatmentPlan", "Treatment plan"],
  ],
  testCase: [
    ["Note", "Note"],
    ["Description", "Description"],
    ["Findings", "Findings"],
  ],
};

/**
 * The record's text tabs: { key, label, missing, editable }. `missing`
 * marks a required item not done; `editable` is an inline fix item.
 */
export function textTabsOf(kind, record) {
  const items = completenessOf(kind, record).items;
  return TEXT_TABS[kind].map(([key, label]) => {
    const item = items.find((i) => i.key === key);
    return { key, label, missing: !!item && item.required && !item.done, editable: !!item };
  });
}

/** The text tab that holds an item's inline fix, or null when it shows elsewhere. */
export function textTabOf(kind, item) {
  return textTabsOf(kind, {}).some((tab) => tab.key === item && tab.editable) ? item : null;
}

/**
 * Whether a click on rendered text starts its inline fix: not when it lands
 * on a button, or ends a selection (one there now that wasn't at the press;
 * a click inside an earlier selection ends none).
 */
export function clickEdits({ selection = "", selectionAtPress = "", onButton = false }) {
  return !onButton && (!selection || selection === selectionAtPress);
}
