// The saved data a removed copy of an extension left in the project: whether there is any,
// when it is from, and the settings a version would run with over it.

/** Whether `{documents, bytes, settings}` holds anything. */
export const hasSaved = (saved) => Boolean(saved && (saved.documents || saved.settings));

const TYPES = { text: "string", choice: "string", number: "number", boolean: "boolean" };
function usable({ type, min = -Infinity, max = Infinity, choices }, value) {
  if (typeof value !== TYPES[type]) return false;
  if (type === "number") return value >= min && value <= max;
  return type !== "choice" || choices.includes(value);
}

/** Each of the `declared` settings' value: the `saved` one if it still fits, and the default otherwise, as Marasi reads them. */
export const currentSettings = (declared, saved) =>
  Object.fromEntries((declared ?? []).map((s) => [s.key, usable(s, saved?.[s.key]) ? saved[s.key] : s.default]));

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The day of `iso`, "today" for `now`'s, and with `time` its time too. */
export function copyDay(iso, { now = new Date(), time = false } = {}) {
  const at = new Date(iso);
  const day = dayFormat.format(at) === dayFormat.format(now) ? "today" : dayFormat.format(at);
  return time ? `${day}, ${timeFormat.format(at)}` : day;
}
