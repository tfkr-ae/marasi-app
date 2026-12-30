// Display, confirmation and error helpers for machine-local rig and Checkpoint
// script approvals (Settings → Rigging and a rig's Permissions section).
import { confirmModal } from "../modals.js";
import { isSuperseded, serviceErrorMessage } from "../service/errors.js";
import { showToast } from "../toasts.js";

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** First 12 hex characters of a SHA-256 digest, for compact display. */
export function shortDigest(digest) {
  if (!digest) return "";
  return digest.slice(0, 12);
}

/** Formats an ISO timestamp for an approval row, or "" when invalid. */
export function approvedDate(iso) {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return DATE_FORMAT.format(parsed);
}

/**
 * Whether an installed rig on the Rigging page can have its machine approval
 * revoked from its Permissions section. Excludes library packages (no id),
 * untrusted/removed rigs, and development-pushed versions (`rig push --watch`).
 */
export function canRevokeRig(ext) {
  return Boolean(ext?.id && ext.digest && ext.status !== "untrusted" && ext.status !== "removed" && !ext.development);
}

/** Installed rigs in the open project whose package digest matches `digest`. */
export function matchingInstalledRigs(digest, installed = []) {
  if (!digest) return [];
  return installed.filter((ext) => ext.status !== "removed" && ext.digest === digest);
}

/**
 * Builds the confirmation modal before revoking a rig or Checkpoint script
 * approval. Always states that revoking stops it in the open project and that
 * other projects will ask again.
 */
export function revokeApprovalPrompt({ kind, label = "", onConfirm }) {
  const isCheckpoint = kind === "checkpoint";
  return confirmModal({
    title: isCheckpoint ? "Revoke Checkpoint script approval?" : `Revoke approval for ${label}?`,
    body: isCheckpoint
      ? "Stops this script if it is running in the open project. Other projects using it will ask for approval again."
      : "Stops this version if it is running in the open project. Other projects using it will ask for approval again.",
    buttonTextConfirm: "Revoke",
    response: (ok) => {
      if (ok) onConfirm?.();
    },
  });
}

/** What a failed revoke says as `{kind, text}`, or null when superseded. */
export function revokeRefusal(err) {
  if (isSuperseded(err)) return null;
  if (err?.code === "not_found") return { kind: "warning", text: "Approval already revoked" };
  const why = serviceErrorMessage(err, "");
  return { kind: "error", text: why ? `Approval not revoked: ${why}` : "Approval not revoked" };
}

/** Toasts `revokeRefusal`. */
export function toastRevokeRefusal(toastStore, err) {
  const said = revokeRefusal(err);
  if (said) showToast(toastStore, said.kind, said.text);
}
