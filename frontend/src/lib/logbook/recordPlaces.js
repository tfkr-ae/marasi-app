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
// are inline fix items; Retests is a finding's self-contained retests panel;
// a test case's Description and Findings are read here and changed elsewhere
// (Edit, the finding).
const TEXT_TABS = {
  finding: [
    ["WriteUp", "Writeup"],
    ["TreatmentPlan", "Treatment plan"],
    ["Retests", "Retests"],
  ],
  testCase: [
    ["Note", "Note"],
    ["Description", "Description"],
    ["Findings", "Findings"],
  ],
};

// Text fields rendered as Markdown (a test case's Description stays plain text).
const MARKDOWN_ITEMS = new Set(["WriteUp", "TreatmentPlan", "Note"]);

/**
 * The record's text tabs: { key, label, missing, editable, markdown, count? }.
 * `missing` marks a required item not done; `editable` is an inline fix item;
 * `markdown` marks fields rendered as offline-safe Markdown; `count` is set
 * on a finding's Retests tab.
 */
export function textTabsOf(kind, record) {
  const items = completenessOf(kind, record).items;
  return TEXT_TABS[kind].map(([key, label]) => {
    const item = items.find((i) => i.key === key);
    return {
      key,
      label,
      missing: !!item && item.required && !item.done,
      editable: !!item,
      markdown: MARKDOWN_ITEMS.has(key),
      ...(key === "Retests" ? { count: (record.Retests ?? []).length } : {}),
    };
  });
}

/** The text tab that holds an item's inline fix, or null when it shows elsewhere. */
export function textTabOf(kind, item) {
  return textTabsOf(kind, {}).some((tab) => tab.key === item && tab.editable) ? item : null;
}

/** The phone's record tabs per kind, by key, in order. */
export const PHONE_TABS = {
  finding: ["text", "evidence", "retests", "details"],
  testCase: ["text", "evidence", "details"],
};

/**
 * The record's tabs on a phone: { key, label, count?, dot? }. The first
 * names the record's main text (Writeup, or a test case's Note); Evidence
 * counts the linked requests; findings also have Retests with its count;
 * Details has a dot while a required item is missing.
 */
export function phoneTabsOf(kind, record) {
  const tabs = {
    text: { label: TEXT_TABS[kind][0][1] },
    evidence: { label: "Evidence", count: (record.Requests ?? []).length },
    retests: { label: "Retests", count: (record.Retests ?? []).length },
    details: { label: "Details", dot: !readinessOf(kind, record).ready },
  };
  return PHONE_TABS[kind].map((key) => ({ key, ...tabs[key] }));
}

/** The key of the phone tab (PHONE_TABS) that holds an item's inline fix, or null. */
export function phoneTabOf(item) {
  if (!item) return null;
  if (item === IN_EVIDENCE) return "evidence";
  if (item === "Retests") return "retests";
  if (IN_CHIPS.has(item)) return "details";
  return "text";
}

/** The open inline fix when it is on this record (ids compare as text), else null. */
export function fixOn(fix, kind, record) {
  return fix && fix.kind === kind && String(fix.id) === String(record?.ID) ? fix : null;
}

/** A finding's CVSS as shown: { score: "7.5", vector } without "CVSS:3.1/", or null with no vector. */
export function cvssOf(record) {
  const vector = record?.CVSSVector?.trim();
  if (!vector) return null;
  return { score: Number(record.CVSSScore).toFixed(1), vector: vector.replace("CVSS:3.1/", "") };
}

/**
 * The evidence viewer's layout in the record view: the list's width
 * (340px full screen, 300px in a record view past 1000px, else 240px), and
 * "stack" (the list above the viewer) on mobile under 560px, else "split".
 */
export function evidenceLayoutOf({ full = false, mobile = false, width = 0 }) {
  return {
    listWidth: full ? 340 : width > 1000 ? 300 : 240,
    layout: mobile && !full && width < 560 ? "stack" : "split",
  };
}

/** Selector for interactive elements inside rendered prose whose clicks should not start editing. */
export const INTERACTIVE_TEXT_TARGET =
  "button, a, img, [data-artifact-inspect], [data-artifact-link], [data-external-link]";

/**
 * Whether a click on rendered text starts its inline fix: not when it lands
 * on a button, link, inline artifact image/link, or ends a selection (one
 * there now that wasn't at the press; a click inside an earlier selection
 * ends none).
 */
export function clickEdits({ selection = "", selectionAtPress = "", onButton = false, onInteractive = false }) {
  return !onButton && !onInteractive && (!selection || selection === selectionAtPress);
}
