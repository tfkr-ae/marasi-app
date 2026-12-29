// What the Extensions page says about an extension: its status, the strip
// under its header, its permissions, its saved data and a refused action.
import { formatBytes } from "../home/overview.js";
import { plural } from "../ledger/counts.js";
import { isSuperseded, serviceErrorMessage } from "../service/errors.js";
import { showToast } from "../toasts.js";
import { interfaceOf } from "./interface/manifest.js";
import { missingKeys } from "./settings.js";

/** An extension's status: `label`, the `dot`'s class and, for one that needs attention, its `tone`. */
export const STATUS = {
  enabled: { label: "Running", dot: "bg-success-500" },
  disabled: { label: "Off", dot: "bg-surface-400" },
  untrusted: { label: "Needs approval", dot: "bg-warning-500", tone: "text-warning-800 dark:text-warning-400" },
  error: { label: "Error", dot: "bg-error-500", tone: "text-error-600 dark:text-error-400" },
};

/** What a prompt says of an interface with `background`. */
export const STARTS_WITH_PROJECT = "Starts with the project";

/** What the app says while it runs no interfaces. */
export const INTERFACES_OFF = "Interfaces are off";

/** Where they are turned on. */
export const interfacesSettingPath = "/settings?section=extensions";

/**
 * The strips under an extension's header, `[{key, tone, text, mono}]`. The
 * page gives a strip its buttons by `key` (StateStrip.svelte). `held` is
 * whether its interface wasn't started, because the app stopped while it ran
 * (createInterfaceStarts.js), and `interfacesOff` whether this app runs none
 * (interfacesAllowed).
 */
export function stripsOf(extension, { held = false, interfacesOff = false } = {}) {
  const strips = [];
  if (extension.status === "untrusted") strips.push({ key: "approval", tone: "warning", text: "Needs approval" });
  if (extension.status === "error") strips.push({ key: "error", tone: "error", text: extension.error || "Didn't load", mono: Boolean(extension.error) });
  const missing = strips.length ? [] : missingKeys(extension);
  if (missing.length) strips.push({ key: "keys", tone: "warning", text: missing.length === 1 ? `${missing[0].label} not set` : `${missing.length} API keys not set` });
  // Its Lua runs all the same.
  const ui = interfaceOf(extension.manifest);
  if (ui?.problem) strips.push({ key: "interface", tone: "warning", text: ui.problem });
  else if (ui && interfacesOff) strips.push({ key: "interfaces-off", tone: "neutral", text: INTERFACES_OFF });
  else if (ui?.background && held && extension.status === "enabled") strips.push({ key: "held", tone: "warning", text: "Interface not started: Marasi App stopped while it ran" });
  if (extension.differsFromLibrary) strips.push({ key: "library", tone: "neutral", text: "Differs from library" });
  return strips;
}

/** An extension's name before something else on one line: a long one is cut short, so that the rest shows. */
export const shortName = (name) => (name.length > 32 ? `${name.slice(0, 31)}…` : name);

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

/**
 * `permissions` as `[{permission, added}]`, the new ones first. `replaced` is
 * what the approved version this one replaced had, or null for none: then
 * nothing is new.
 */
export function permissionRows(permissions, replaced = null) {
  const rows = permissions.map((permission) => ({ permission, added: replaced !== null && !replaced.includes(permission) }));
  return [...rows.filter((r) => r.added), ...rows.filter((r) => !r.added)];
}

// The permissions Marasi's catalog gives an exfiltration warning.
const EXFILTRATION = new Set(["network", "hooks:write"]);

/** Whether any of `permissions` can send project data outside Marasi. */
export const exfiltrates = (permissions) => permissions.some((p) => EXFILTRATION.has(p));

// Those that hand an interface project data. Updating a finding, a test case
// or a launchpad answers with all of it.
const readsProject = (permission) => permission.endsWith(":read") || permission === "logbook:write" || permission === "launchpad:write";

/**
 * Whether approving `permissions` needs the warning that project data can get
 * out. On iOS and Android an interface can put what it reads in the name of a
 * host it connects to (docs/agents/maps/marasi-service.md), so there any that
 * reads does. `opens`
 * is whether an interface is approved too. A link's prompt goes by
 * `exfiltrates` alone.
 */
export const approvalWarns = (permissions, { opens, platform }) => exfiltrates(permissions) || ((platform === "android" || platform === "ios") && opens && permissions.some(readsProject));

/** An extension's `{documents, bytes, settings}` in words, "" with nothing saved. */
export function savedText({ documents, bytes, settings }) {
  if (!documents) return settings ? "Settings" : "";
  return `${plural(documents, "document")}, ${formatBytes(bytes)}${settings ? " and settings" : ""}`;
}

const CHANGED = {
  project_changed: "Project changed",
  connection_changed: "Connection changed",
  extension_changed: "Extension changed",
  extension_untrusted: "Needs approval",
  extension_disabled: "Extension is off",
  extension_error: "Extension has an error",
  extension_busy: "Extension is busy",
  extension_removed: "Extension is gone",
  extension_already_installed: "Already in this project",
  extension_not_removed: "Already in this project",
  function_not_found: "Route is gone",
  not_found: "Extension is gone",
  revision_conflict: "Changed elsewhere",
};

/**
 * What a refused action says, `{kind, text}`, or null for one the app has
 * moved on from. `what` is what didn't happen, such as "Not uninstalled".
 */
export function refusal(what, err) {
  if (isSuperseded(err)) return null;
  if (CHANGED[err?.code]) return { kind: "warning", text: CHANGED[err.code] };
  // Marasi's text on one is about the zip inside.
  if (err?.code === "invalid_extension_archive") return { kind: "error", text: "Not an extension package" };
  const why = serviceErrorMessage(err, "");
  return { kind: "error", text: why ? `${what}: ${why}` : what };
}

// Refusals of a call to an Extension route that are Marasi's, though they
// come with a message.
const MOVED_ON = new Set(["project_changed", "extension_changed", "superseded"]);

/**
 * The `{code, message}` an extension refused a call to its route with, or null
 * when Marasi did (`refusal` words those). An extension picks its own codes,
 * `not_found` included, but always gives a message.
 */
export function ownRefusal(err) {
  const { error, message } = err?.body ?? {};
  return typeof message === "string" && !MOVED_ON.has(err.code) ? { code: error ?? "", message } : null;
}

/** Toasts `refusal`. */
export function toastRefusal(toastStore, what, err) {
  const said = refusal(what, err);
  if (said) showToast(toastStore, said.kind, said.text);
}
