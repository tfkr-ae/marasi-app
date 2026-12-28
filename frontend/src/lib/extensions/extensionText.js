// What the Extensions page says about an extension: its status, the strip
// under its header, its permissions, its saved data and a refused action.
import { formatBytes } from "../home/overview.js";
import { isSuperseded, serviceErrorMessage } from "../service/errors.js";
import { showToast } from "../toasts.js";

/** An extension's status: `label`, the `dot`'s class and, for one that needs attention, its `tone`. */
export const STATUS = {
  enabled: { label: "Running", dot: "bg-success-500" },
  disabled: { label: "Off", dot: "bg-surface-400" },
  untrusted: { label: "Needs approval", dot: "bg-warning-500", tone: "text-warning-800 dark:text-warning-400" },
  error: { label: "Error", dot: "bg-error-500", tone: "text-error-600 dark:text-error-400" },
};

/**
 * The strips under an extension's header, `[{key, tone, text, mono}]`. The
 * page gives a strip its buttons by `key` (StateStrip.svelte).
 */
export function stripsOf(extension) {
  const strips = [];
  if (extension.status === "untrusted") strips.push({ key: "approval", tone: "warning", text: "Needs approval" });
  if (extension.status === "error") strips.push({ key: "error", tone: "error", text: extension.error || "Didn't load", mono: Boolean(extension.error) });
  return strips;
}

const PERMISSIONS = {
  "hooks:read": "See in-scope traffic as it passes, and highlight it",
  "hooks:write": "Change, drop or skip in-scope requests and responses",
  "traffic:read": "Read stored requests and responses",
  "traffic:write": "Change notes, highlights and metadata on stored requests",
  "logbook:read": "Read test cases and findings",
  "logbook:write": "Create, change and delete test cases and findings",
  "launchpad:read": "Read launchpads",
  "launchpad:write": "Create, change and delete launchpads",
  "scope:read": "Read the scope rules",
  "scope:write": "Add and change its own scope rules",
  network: "Make its own network requests",
  "ui:navigate": "Ask to open pages in the app",
};

/** What `permission` allows, in plain language. */
export const permissionText = (permission) => PERMISSIONS[permission] ?? permission;

// The permissions Marasi's catalog gives an exfiltration warning.
const EXFILTRATION = new Set(["network", "hooks:write"]);

/** Whether any of `permissions` can send project data outside Marasi. */
export const exfiltrates = (permissions) => permissions.some((p) => EXFILTRATION.has(p));

/** An extension's `{documents, bytes, settings}` in words, "" with nothing saved. */
export function savedText({ documents, bytes, settings }) {
  if (!documents) return settings ? "Settings" : "";
  return `${documents} document${documents === 1 ? "" : "s"}, ${formatBytes(bytes)}${settings ? " and settings" : ""}`;
}

const CHANGED = {
  project_changed: "Project changed",
  extension_changed: "Extension changed",
  extension_untrusted: "Needs approval",
  extension_disabled: "Extension is off",
  extension_error: "Extension has an error",
  extension_busy: "Extension is busy",
  extension_removed: "Extension is gone",
  not_found: "Extension is gone",
};

/**
 * What a refused action says, `{kind, text}`, or null for one the app has
 * moved on from. `what` is what didn't happen, such as "Not uninstalled".
 */
export function refusal(what, err) {
  if (isSuperseded(err)) return null;
  if (CHANGED[err?.code]) return { kind: "warning", text: CHANGED[err.code] };
  const why = serviceErrorMessage(err, "");
  return { kind: "error", text: why ? `${what}: ${why}` : what };
}

/** Toasts `refusal`. */
export function toastRefusal(toastStore, what, err) {
  const said = refusal(what, err);
  if (said) showToast(toastStore, said.kind, said.text);
}
