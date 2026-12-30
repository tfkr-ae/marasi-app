import test from "node:test";
import assert from "node:assert/strict";
import {
  buildRetestPayload,
  formatRetestTimestamp,
  fromLocalDateTimeInput,
  retestChangedElsewhere,
  retestEditDirty,
  retestNoteSnippet,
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

test("buildRetestPayload omits TestedAt when untouched on create or edit and sends RFC 3339 UTC ISO when modified", () => {
  const initialLocal = "2026-06-10T16:20";
  // Untouched create: omits TestedAt so the service stamps exact current UTC time.
  const untouchedCreate = buildRetestPayload({
    status: "Fixed",
    note: "Verified patch",
    testedAtLocal: initialLocal,
    initialTestedAtLocal: initialLocal,
  });
  assert.deepEqual(untouchedCreate, { Status: "Fixed", Note: "Verified patch" });
  assert.equal("TestedAt" in untouchedCreate, false);

  // Untouched edit: omits TestedAt so sub-minute precision and sort order are preserved.
  const untouchedEdit = buildRetestPayload({
    status: "Partial",
    note: "Updated note",
    testedAtLocal: initialLocal,
    initialTestedAtLocal: initialLocal,
  });
  assert.deepEqual(untouchedEdit, { Status: "Partial", Note: "Updated note" });
  assert.equal("TestedAt" in untouchedEdit, false);

  // Modified timestamp: sends RFC 3339 UTC ISO.
  const modified = buildRetestPayload({
    status: "Vulnerable",
    note: "Backdated",
    testedAtLocal: "2026-06-10T16:25",
    initialTestedAtLocal: initialLocal,
  });
  assert.deepEqual(modified, {
    Status: "Vulnerable",
    Note: "Backdated",
    TestedAt: new Date(2026, 5, 10, 16, 25, 0).toISOString(),
  });
});

test("retestChangedElsewhere detects remote status, note, or timestamp changes relative to initial snapshot", () => {
  const tested = new Date(2026, 5, 10, 16, 20, 45);
  const initial = {
    status: "Vulnerable",
    note: "Initial note",
    testedAtLocal: "2026-06-10T16:20",
  };
  const same = { Status: "Vulnerable", Note: "Initial note", TestedAt: tested.toISOString() };
  assert.equal(retestChangedElsewhere(initial, same), false);
  assert.equal(retestChangedElsewhere(initial, { ...same, Status: "Fixed" }), true);
  assert.equal(retestChangedElsewhere(initial, { ...same, Note: "Remote edit" }), true);
  assert.equal(
    retestChangedElsewhere(initial, { ...same, TestedAt: new Date(2026, 5, 10, 16, 21, 0).toISOString() }),
    true,
  );
});

test("retestNoteSnippet strips Markdown syntax into a concise single-line preview", () => {
  assert.equal(retestNoteSnippet(""), "");
  assert.equal(retestNoteSnippet("   \n\t "), "");
  assert.equal(
    retestNoteSnippet("## Retest summary\n\nDirect `GET /profile?id=2` still returned **200 OK**."),
    "Retest summary Direct GET /profile?id=2 still returned 200 OK.",
  );
  assert.equal(
    retestNoteSnippet("Server returns `403`.\n\n![Verified 403](artifact:abc-123)\nSee [report](https://example.com)."),
    "Server returns 403. Verified 403 See report.",
  );
  assert.equal(retestNoteSnippet("- First item\n- Second item\n> Quoted line"), "First item Second item Quoted line");
});
