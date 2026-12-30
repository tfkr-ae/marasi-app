import test from "node:test";
import assert from "node:assert/strict";
import {
  formatRetestTimestamp,
  fromLocalDateTimeInput,
  retestEditDirty,
  retestRequestsDiff,
  toLocalDateTimeInput,
} from "./retestForm.js";

test("toLocalDateTimeInput formats Dates and RFC 3339 strings as local YYYY-MM-DDTHH:mm", () => {
  const local = new Date(2026, 2, 5, 9, 7, 42);
  assert.equal(toLocalDateTimeInput(local), "2026-03-05T09:07");
  assert.equal(toLocalDateTimeInput(local.toISOString()), "2026-03-05T09:07");
  assert.equal(toLocalDateTimeInput(""), "");
  assert.equal(toLocalDateTimeInput("not-a-date"), "");
  assert.equal(toLocalDateTimeInput(null), "");
});

test("fromLocalDateTimeInput converts local datetime-local values to RFC 3339 UTC ISO strings", () => {
  const iso = fromLocalDateTimeInput("2026-03-05T09:07");
  assert.equal(iso, new Date(2026, 2, 5, 9, 7, 0).toISOString());
  assert.equal(toLocalDateTimeInput(iso), "2026-03-05T09:07");

  const withSeconds = fromLocalDateTimeInput("2026-03-05T09:07:30");
  assert.equal(withSeconds, new Date(2026, 2, 5, 9, 7, 30).toISOString());
});

test("fromLocalDateTimeInput rejects empty, malformed, and calendar-rollover dates", () => {
  assert.equal(fromLocalDateTimeInput(""), "");
  assert.equal(fromLocalDateTimeInput("2026-03-05"), "");
  assert.equal(fromLocalDateTimeInput("2026-02-31T10:00"), "");
  assert.equal(fromLocalDateTimeInput("2026-13-01T10:00"), "");
  assert.equal(fromLocalDateTimeInput("2026-03-05T25:00"), "");
});

test("formatRetestTimestamp renders a concise local timestamp and handles invalid input", () => {
  const local = new Date(2026, 11, 30, 14, 5, 0);
  assert.equal(formatRetestTimestamp(local.toISOString()), "2026-12-30 14:05");
  assert.equal(formatRetestTimestamp(local), "2026-12-30 14:05");
  assert.equal(formatRetestTimestamp(""), "");
  assert.equal(formatRetestTimestamp("bogus"), "");
});

test("retestEditDirty tracks status, note, and minute-precision tested_at changes", () => {
  const tested = new Date(2026, 5, 10, 16, 20, 45);
  const retest = {
    Status: "Vulnerable",
    Note: "Still reproducible",
    TestedAt: tested.toISOString(),
  };
  const cleanDraft = {
    status: "Vulnerable",
    note: "Still reproducible",
    testedAtLocal: "2026-06-10T16:20",
  };
  assert.equal(retestEditDirty(retest, cleanDraft), false, "unchanged draft is clean even when seconds differed");
  assert.equal(retestEditDirty(retest, { ...cleanDraft, status: "Fixed" }), true);
  assert.equal(retestEditDirty(retest, { ...cleanDraft, note: "Patched" }), true);
  assert.equal(retestEditDirty(retest, { ...cleanDraft, testedAtLocal: "2026-06-10T16:21" }), true);
});

test("retestRequestsDiff reports added, removed, dirty state, and summary phrases", () => {
  assert.deepEqual(retestRequestsDiff(["r1", "r2"], ["r1", "r2"]), {
    added: [],
    removed: [],
    dirty: false,
    summary: [],
  });
  assert.deepEqual(retestRequestsDiff(["r1", "r2"], ["r2", "r3", "r4"]), {
    added: ["r3", "r4"],
    removed: ["r1"],
    dirty: true,
    summary: ["+2 requests", "−1 request"],
  });
});
