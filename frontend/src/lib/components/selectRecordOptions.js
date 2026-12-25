// Option builder and filter for Skeleton Autocomplete modals over findings and
// test cases. Skeleton renders `option.label` with `{@html}`, so the label is
// HTML-escaped while filtering matches the raw title.
import { escapeHtml } from "../escapeHtml.js";

/**
 * Builds Autocomplete options for `records` filtered by link/unlink `mode`
 * against `requestID`.
 */
export function recordOptions(records, requestID, mode) {
  return [...(records ?? [])]
    .reverse()
    .filter((record) => {
      const linked = Boolean(record.Requests?.includes(requestID));
      return mode === "unlink" ? linked : !linked;
    })
    .map((record, i) => {
      const rawLabel = `${i + 1} - ${record.Title ?? ""}`;
      return {
        ...record,
        rawLabel,
        label: escapeHtml(rawLabel),
        value: record.ID,
      };
    });
}

/** Filters `options` against `input` using the unescaped title text. */
export function filterRecordOptions(options, input) {
  const query = String(input ?? "").toLowerCase().trim();
  if (!query) return options;
  return options.filter((opt) => (opt.rawLabel ?? "").toLowerCase().includes(query));
}
