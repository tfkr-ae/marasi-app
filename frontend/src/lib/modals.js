import { escapeHtml } from "./escapeHtml.js";

// Skeleton's built-in confirm, prompt and alert modals render `title` and
// `body` with `{@html}`, and they carry names and titles a researcher or a
// project chose. Building them here escapes both so they show as written and
// never run as markup. `lib/modalTexts.test.js` fails on a confirm, prompt or
// alert modal built anywhere else.

function modalSettings(type, { title, body, ...rest } = {}) {
  const settings = { type, ...rest };
  if (title != null) settings.title = escapeHtml(title);
  if (body != null) settings.body = escapeHtml(body);
  return settings;
}

/** A Skeleton confirm modal with `title` and `body` escaped as text. */
export function confirmModal(options) {
  return modalSettings("confirm", options);
}

/**
 * A Skeleton prompt modal with `title` and `body` escaped as text. `value`
 * stays unescaped because Skeleton binds it directly to the `<input>`.
 */
export function promptModal(options) {
  return modalSettings("prompt", options);
}

/** A Skeleton alert modal with `title` and `body` escaped as text. */
export function alertModal(options) {
  return modalSettings("alert", options);
}
