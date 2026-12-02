// Where a record's items show in the record view. Linked requests live in
// the evidence's tab row (Requests missing, Link); the CVSS score, a
// finding's test case and a test case's category are chips under the
// header (RecordChips); the rest are checklist rows. Every required item,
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

/** The checklist's Required rows: the items neither the chip row nor the evidence shows. */
export function checklistOf(kind, record) {
  const completeness = completenessOf(kind, record);
  const listed = completeness.items.filter((item) => item.key !== IN_EVIDENCE && !IN_CHIPS.has(item.key));
  const groups = [["Required", listed.filter((item) => item.required)]].filter(([, items]) => items.length);
  return { groups, done: completeness.done, total: completeness.total, status: completeness.status };
}
