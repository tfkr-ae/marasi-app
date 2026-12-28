// An extension's settings and API keys: what its manifest declares, against
// the values and the keys that are saved.

/** The settings `extension` declares, `[{key, label, type, default, min, max, choices}]`. */
export const declaredSettings = (extension) => extension?.manifest?.settings ?? [];

/** The API keys `extension` declares, `[{key, label, description}]`. */
export const declaredKeys = (extension) => extension?.manifest?.secrets ?? [];

/** The declared keys that aren't saved; none while that isn't known. */
export const missingKeys = (extension) => (extension?.savedKeys ? declaredKeys(extension).filter(({ key }) => !extension.savedKeys.includes(key)) : []);

const changed = (setting, values) => values[setting.key] !== undefined && values[setting.key] !== setting.default;

/** The `values` that differ from their default, by key. */
export const nonDefault = (declared, values) => Object.fromEntries(declared.filter((s) => changed(s, values)).map(({ key }) => [key, values[key]]));

/**
 * What an approval saves of the reviewed `values`, or undefined for nothing.
 * Marasi merges it over the `saved` ones, so one that was reset is named with
 * its default. Settings left at their default aren't saved: an extension with
 * no saved data starts without asking the next time it is installed.
 */
export function reviewedSettings(declared, saved, values) {
  const reviewed = declared.filter((s) => changed(s, values) || changed(s, saved));
  return reviewed.length ? Object.fromEntries(reviewed.map(({ key }) => [key, values[key]])) : undefined;
}

/** A setting's value in words. */
export function valueText(value) {
  if (typeof value === "boolean") return value ? "on" : "off";
  return value === "" ? "empty" : String(value);
}

/** The number typed as `text`, kept within the setting's limits; `current` when it isn't one. */
export function numberOf({ min = -Infinity, max = Infinity }, text, current) {
  const number = text.trim() === "" ? NaN : Number(text);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : current;
}
