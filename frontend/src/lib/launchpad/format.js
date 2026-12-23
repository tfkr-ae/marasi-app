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

/** What an entry is called: its name, else its path with the query. */
export const entryLabel = (entry) => entry.Name || entry.Path;

/**
 * The entry row's length column: the response length once the entry has a
 * response, else blank. Marasi reports an unanswered pair's length as "0"
 * (status code 0 while pending, -1 when its launch ended without one).
 */
export function entryLengthText(entry) {
  return entry?.StatusCode > 0 ? String(entry.Length ?? "") : "";
}

// An RFC 3339 time split into its whole seconds and the fraction after
// them. Marasi writes Go's nanoseconds, and Date keeps only milliseconds,
// so the fraction is read here and only the whole seconds go to Date.
const RFC3339 = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/i;

function rfc3339(iso) {
  const match = typeof iso === "string" ? RFC3339.exec(iso) : null;
  if (!match) return null;
  const whole = Date.parse(match[1] + match[3].toUpperCase());
  if (Number.isNaN(whole)) return null;
  return { whole, fraction: match[2] ? Number(`0.${match[2]}`) * 1000 : 0 };
}

/**
 * The response time in milliseconds: from Marasi's proxy taking the request
 * (requested_at) to the whole response having arrived (responded_at). null
 * without both times, or when they run backwards.
 */
export function responseMillis(requestedAt, respondedAt) {
  const start = rfc3339(requestedAt);
  const end = rfc3339(respondedAt);
  if (!start || !end) return null;
  const ms = end.whole - start.whole + (end.fraction - start.fraction);
  return ms >= 0 ? ms : null;
}

const tenthsFormat = new Intl.NumberFormat([], { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const millisFormat = new Intl.NumberFormat([], { maximumFractionDigits: 0 });

/**
 * A response time as the Launchpad shows it, always in milliseconds so two
 * read alike: "0.4 ms" and "9.8 ms" under ten, then "184 ms" and "5,023 ms".
 * Blank for none.
 */
export function durationText(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "";
  if (ms < 0.05) return "< 0.1 ms";
  const tenths = Math.round(ms * 10) / 10;
  return tenths < 10 ? `${tenthsFormat.format(tenths)} ms` : `${millisFormat.format(ms)} ms`;
}

/** The entry's response time ("184 ms") once it has a response, else blank. */
export function entryTimeText(entry) {
  return entry?.StatusCode > 0 ? durationText(responseMillis(entry.RequestedAt, entry.RespondedAt)) : "";
}

/** What the response time measures, for its tooltip. */
export const RESPONSE_TIME_HINT = "Response time: request taken to whole response received";
