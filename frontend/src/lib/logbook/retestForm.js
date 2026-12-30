// Pure helpers for the Retests tab: converting between RFC 3339 UTC ISO
// timestamps and local <input type="datetime-local"> values, formatting
// timestamps for display, checking edit dirtiness, and summarizing staged
// request-link diffs.
import { plural } from "../ledger/counts.js";

const pad2 = (n) => String(n).padStart(2, "0");

function parseDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formats a Date or RFC 3339 timestamp string as local `YYYY-MM-DDTHH:mm`
 * suitable for `<input type="datetime-local">`, or `""` when invalid.
 */
export function toLocalDateTimeInput(value) {
  const d = parseDate(value);
  if (!d) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Converts a local `YYYY-MM-DDTHH:mm` (or `YYYY-MM-DDTHH:mm:ss`) value from
 * `<input type="datetime-local">` to an RFC 3339 UTC ISO string, or `""` on
 * empty, malformed, or rolled-over calendar dates.
 */
export function fromLocalDateTimeInput(value) {
  if (typeof value !== "string") return "";
  const match = LOCAL_DATETIME_RE.exec(value.trim());
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return "";
  const d = new Date(year, month - 1, day, hour, minute, second, 0);
  if (
    Number.isNaN(d.getTime()) ||
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hour ||
    d.getMinutes() !== minute ||
    d.getSeconds() !== second
  ) {
    return "";
  }
  return d.toISOString();
}

/** Formats an RFC 3339 timestamp (or Date) as local `YYYY-MM-DD HH:mm`, or `""` when invalid. */
export function formatRetestTimestamp(value) {
  const d = parseDate(value);
  if (!d) return "";
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Whether an inline retest edit form has changes relative to `retest`. */
export function retestEditDirty(retest, draft) {
  if (!retest || !draft) return false;
  if ((draft.status ?? "") !== (retest.Status ?? "")) return true;
  if ((draft.note ?? "") !== (retest.Note ?? "")) return true;
  return (draft.testedAtLocal ?? "") !== toLocalDateTimeInput(retest.TestedAt);
}

/**
 * Whether `retest` changed elsewhere relative to the initial snapshot taken
 * when the edit form opened (`initialStatus`, `initialNote`, `initialTestedAtLocal`).
 */
export function retestChangedElsewhere(initial, retest) {
  if (!initial || !retest) return false;
  if ((retest.Status ?? "") !== (initial.status ?? "")) return true;
  if ((retest.Note ?? "") !== (initial.note ?? "")) return true;
  return toLocalDateTimeInput(retest.TestedAt) !== (initial.testedAtLocal ?? "");
}

/**
 * Builds the create/update retest fields payload. Omits `TestedAt` unless
 * `testedAtLocal` changed from `initialTestedAtLocal`, so untouched creates
 * let Marasi stamp exact UTC time and untouched edits preserve sub-minute
 * precision.
 */
export function buildRetestPayload({ status, note, testedAtLocal, initialTestedAtLocal }) {
  const payload = {
    Status: status,
    Note: note,
  };
  if (testedAtLocal !== initialTestedAtLocal) {
    const iso = fromLocalDateTimeInput(testedAtLocal);
    if (iso) payload.TestedAt = iso;
  }
  return payload;
}

/** Summarizes staged additions and removals on a retest's linked requests. */
export function retestRequestsDiff(originalIds, draftIds) {
  const orig = originalIds ?? [];
  const draft = draftIds ?? [];
  const origSet = new Set(orig.map(String));
  const draftSet = new Set(draft.map(String));
  const added = draft.filter((id) => !origSet.has(String(id)));
  const removed = orig.filter((id) => !draftSet.has(String(id)));
  const summary = [];
  if (added.length) summary.push(`+${plural(added.length, "request")}`);
  if (removed.length) summary.push(`−${plural(removed.length, "request")}`);
  return { added, removed, dirty: added.length > 0 || removed.length > 0, summary };
}

/**
 * Produces a concise single-line plain-text summary of a Markdown retest note
 * for collapsed desktop retest cards.
 */
export function retestNoteSnippet(note) {
  if (typeof note !== "string") return "";
  const trimmed = note.trim();
  if (!trimmed) return "";
  return trimmed
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, "$1")
    .replace(/^[ \t]*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+\.\s+)/gm, "")
    .replace(/[*_~`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
