// Rail tile badge normalization and presentation for rig interfaces.
// Matches Checkpoint, Armory, and Rigging badge sizing and positioning while
// supporting neutral, warning, and error tones.

// Full class names so Tailwind keeps every class.
export const BADGE_TONES = {
  neutral: { pill: "variant-filled-surface", dot: "bg-surface-500 dark:bg-surface-300" },
  warning: { pill: "variant-filled-warning", dot: "bg-warning-500" },
  error: { pill: "variant-filled-error", dot: "bg-error-500" },
};

/**
 * Normalizes a badge payload from `rig.event` ("badge") or `marasi.ui.set_badge`.
 * Any payload with `!(count > 0)` and `dot !== true` (including `null` and `{}`)
 * clears the badge and returns `null`. Omitted tone defaults to `"neutral"`.
 */
export function normalizeBadge(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const count = typeof payload.count === "number" && Number.isInteger(payload.count) && payload.count > 0 ? payload.count : 0;
  const dot = payload.dot === true;
  if (!(count > 0) && !dot) return null;
  const tone = Object.hasOwn(BADGE_TONES, payload.tone) ? payload.tone : "neutral";
  return { count, dot, tone };
}

/**
 * Presentation of an interface rail tile's badge (empty label and dot when none).
 * `badge` is a normalized `{ count, dot, tone }` from `interfaceBadgesStore`, or null/undefined.
 */
export function interfaceTileBadge(title, badge) {
  if (!badge) return { label: null, dot: "", tone: null, pillClass: "", title, ariaLabel: "" };
  const tone = Object.hasOwn(BADGE_TONES, badge.tone) ? badge.tone : "neutral";
  const classes = BADGE_TONES[tone];
  if (badge.count > 0) {
    const label = badge.count > 99 ? "99+" : String(badge.count);
    return {
      label,
      dot: "",
      tone,
      pillClass: classes.pill,
      title: `${title} · ${badge.count}`,
      ariaLabel: `${title} · ${badge.count}`,
    };
  }
  if (badge.dot) {
    return {
      label: null,
      dot: classes.dot,
      tone,
      pillClass: "",
      title,
      ariaLabel: "",
    };
  }
  return { label: null, dot: "", tone: null, pillClass: "", title, ariaLabel: "" };
}
