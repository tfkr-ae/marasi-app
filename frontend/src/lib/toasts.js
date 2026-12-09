import { isSuperseded } from "./service/errors.js";

// Every toast in the app is one of four kinds, and its kind alone sets its
// colour and how long it shows (docs/agents/maps/ui.md, "Toasts"):
//
//   neutral  an action you took is done, or a hint about why it didn't run
//            ("Add a title first"); also every Undo and Jump-to toast.
//   success  the app recovered ("Reconnected") or a long job finished
//            ("Update installed").
//   warning  something went only partly right, the app is degraded, or what
//            you asked for no longer exists.
//   error    an action failed.
//
// Call sites never pick a colour or a timeout: `lib/toastKinds.test.js`
// fails on a toast built anywhere but here.

export const TOAST_KINDS = Object.freeze(["neutral", "success", "warning", "error"]);

const BACKGROUNDS = Object.freeze({
  neutral: "toast-neutral",
  success: "variant-filled-success",
  warning: "variant-filled-warning",
  error: "variant-filled-error",
});

/** How long a confirmation shows. */
export const SHORT_TOAST_MS = 3000;
/** How long a warning, an error, or a toast with a button shows. */
export const LONG_TOAST_MS = 6000;

/**
 * `value` as toast text. Skeleton draws a toast's message and action label
 * as HTML ({@html}), and they carry names and errors a researcher or an
 * extension chose, or text from captured traffic: escaped, they show as
 * written and never run as markup.
 */
export function toastText(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * The Skeleton toast settings for a `kind` toast (an unknown kind is
 * neutral). Options: `action` ({label, response}) adds a button, `sticky`
 * keeps the toast until it is dismissed or closed, for a state that lasts
 * ("Lost connection…") or an error worth reading in full, and `callback`
 * hears it open and close (Skeleton's `{id, status}`).
 */
export function toastSettings(kind, message, { action, sticky = false, callback } = {}) {
  const known = TOAST_KINDS.includes(kind) ? kind : "neutral";
  const settings = { message: toastText(message), background: BACKGROUNDS[known] };
  // A sticky toast is read at leisure, so it shows its whole message.
  if (sticky) Object.assign(settings, { autohide: false, classes: "toast-full" });
  else settings.timeout = action || known === "warning" || known === "error" ? LONG_TOAST_MS : SHORT_TOAST_MS;
  if (action) settings.action = { ...action, label: toastText(action.label) };
  if (callback) settings.callback = callback;
  return settings;
}

/** Shows a `kind` toast and returns its id. */
export function showToast(toastStore, kind, message, options) {
  return toastStore.trigger(toastSettings(kind, message, options));
}

/** A neutral toast: an action is done, or a hint about why it didn't run. */
export function toastDone(toastStore, message, options) {
  return showToast(toastStore, "neutral", message, options);
}

/** A success toast: a recovery, or a long job that finished. */
export function toastSuccess(toastStore, message, options) {
  return showToast(toastStore, "success", message, options);
}

/** A warning toast: a partial failure, a degraded state, or something gone. */
export function toastWarning(toastStore, message, options) {
  return showToast(toastStore, "warning", message, options);
}

/**
 * Shows an error toast: `message`, then ": <error>" when there is an error,
 * such as "Failed to save the query: disk full". An action a connection
 * switch stopped (superseded) shows nothing.
 */
export function toastError(toastStore, message, error, options) {
  if (isSuperseded(error)) return;
  return showToast(toastStore, "error", error ? `${message}: ${String(error)}` : message, options);
}

/**
 * Shows a neutral toast whose `label` button closes it and calls `go`,
 * which leaves for another page.
 */
export function toastJump(toastStore, message, label, go) {
  return toastDone(toastStore, message, { action: { label, response: go } });
}

/**
 * Shows a neutral toast whose Undo button closes it and calls `undo`.
 */
export function toastUndo(toastStore, message, undo) {
  return toastDone(toastStore, message, { action: { label: "Undo", response: undo } });
}
