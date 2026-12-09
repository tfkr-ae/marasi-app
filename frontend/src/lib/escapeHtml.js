/**
 * Escapes HTML special characters so `value` shows as literal text inside
 * HTML element content (such as Skeleton's `{@html}` slots) or quoted
 * attributes.
 */
export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
