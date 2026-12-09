// Display helpers for the Launchpad page.

/** What a launchpad without a name is called, here and in the Ledger. */
export const UNTITLED_LAUNCHPAD = "Untitled launchpad";

/** Marasi's primary variant: ghost in light mode, filled in dark. */
export const primaryVariant = (lightMode) =>
  lightMode ? "variant-ghost-primary ring-0 shadow-none" : "variant-filled-primary";

/** Marasi's tertiary variant, for test cases: ghost in light mode, filled in dark. */
export const tertiaryVariant = (lightMode) =>
  lightMode ? "variant-ghost-tertiary ring-0 shadow-none" : "variant-filled-tertiary";

/** Marasi's neutral variant, as Home's Open Project: ghost in light mode, filled in dark. */
export const neutralVariant = (lightMode) =>
  lightMode ? "variant-ghost border-0 ring-0" : "variant-filled";

/**
 * Success (green) and error (red) in the theme's variant, ghost in light
 * mode and filled in dark, as primaryVariant. Only the scope rule modal's
 * Include and Exclude take them (buttonVariants.test.js).
 */
export const successVariant = (lightMode) => (lightMode ? "variant-ghost-success ring-0 shadow-none" : "variant-filled-success");
export const errorVariant = (lightMode) => (lightMode ? "variant-ghost-error ring-0 shadow-none" : "variant-filled-error");

/** A small square primary button, as the connection screens use. */
export const primaryButton = (lightMode) => `btn btn-sm rounded-none ${primaryVariant(lightMode)}`;

/** A small square neutral button, as the connection screens use. */
export const neutralButton = (lightMode) => `btn btn-sm rounded-none ${neutralVariant(lightMode)}`;

/** Text colour class for an HTTP status code; pending (0, or -1 as stored) is dimmed. */
export function statusClass(code) {
  if (!(code > 0)) return "opacity-50";
  if (code < 300) return "text-success-500";
  // warning-500 is unreadable on a light surface.
  if (code < 400) return "text-warning-800 dark:text-warning-500";
  return "text-error-500";
}

/** Text colour class by HTTP method; methods not listed take none. */
export const METHOD_CLASS = {
  POST: "text-tertiary-700 dark:text-tertiary-500",
  // warning-500 is unreadable on a light surface.
  PUT: "text-warning-800 dark:text-warning-500",
  PATCH: "text-warning-800 dark:text-warning-500",
  DELETE: "text-error-500",
};

/**
 * How a launch that did not complete ended, for the tree and the response
 * pane: "Cancelled", "Failed: upstream_error", or null when it is pending,
 * completed, or not a launch.
 */
export function launchEndText(launch) {
  if (launch?.Status === "cancelled") return "Cancelled";
  if (launch?.Status === "failed") return launch.Reason ? `Failed: ${launch.Reason}` : "Failed";
  return null;
}

// What `toLocaleTimeString([], { hour12: false })` formats with, built once:
// that call builds a new formatter every time, which cost the Ledger about
// 3 ms a visit for its Time column. Cache formatted timestamps so scrolling
// and re-renders never re-parse ISO strings or re-run Intl formatting.
const timeFormat = new Intl.DateTimeFormat([], { hour12: false, hour: "numeric", minute: "numeric", second: "numeric" });
const shortTimeCache = new Map();
const SHORT_TIME_CACHE_MAX = 4096;

export function shortTime(iso) {
  if (!iso) return "";
  const cached = shortTimeCache.get(iso);
  if (cached !== undefined) return cached;
  const date = new Date(iso);
  const formatted = Number.isNaN(date.getTime()) ? "Invalid Date" : timeFormat.format(date);
  if (shortTimeCache.size >= SHORT_TIME_CACHE_MAX) shortTimeCache.clear();
  shortTimeCache.set(iso, formatted);
  return formatted;
}

/**
 * The entry row's length column: the response length once the entry has a
 * response, else blank. Marasi reports an unanswered pair's length as "0"
 * (status code 0 while pending, -1 when its launch ended without one).
 */
export function entryLengthText(entry) {
  return entry?.StatusCode > 0 ? String(entry.Length ?? "") : "";
}
