// Where a record's items show in the record view. Linked requests live in
// the evidence's tab row (Requests missing, Link), not the checklist; it is
// still a required item of a finding, so the checklist's count keeps it.
import { completenessOf } from "../../stores/createLogbookStore.js";

const IN_EVIDENCE = "Requests";

/** Whether the evidence's tab row flags Requests missing: a required item not done. */
export function requestsMissing(kind, record) {
  const item = completenessOf(kind, record).items.find((i) => i.key === IN_EVIDENCE);
  return !!item && item.required && !item.done;
}

/** The checklist's Required and Optional rows (without Linked requests) and its required count. */
export function checklistOf(kind, record) {
  const completeness = completenessOf(kind, record);
  const listed = completeness.items.filter((item) => item.key !== IN_EVIDENCE);
  const groups = [
    ["Required", listed.filter((item) => item.required)],
    ["Optional", listed.filter((item) => !item.required)],
  ].filter(([, items]) => items.length);
  return { groups, done: completeness.done, total: completeness.total, status: completeness.status };
}
