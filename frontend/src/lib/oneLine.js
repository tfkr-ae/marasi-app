// Captured text can hold any character. U+2028 and U+2029 break the line in
// WebKit even under `white-space: nowrap` (Chrome keeps one line), control
// characters are invisible, and bidi overrides reorder the text after them.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

/**
 * Captured text (a host or path) as one readable line: each such character
 * as its percent escape. For display only: queries, copies and tooltips keep
 * the captured text.
 */
export function oneLine(text) {
  return String(text ?? "").replace(UNSAFE, encodeURIComponent);
}
