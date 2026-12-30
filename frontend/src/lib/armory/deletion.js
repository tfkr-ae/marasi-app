// What a stopped delete of an Armory run or template says in its toast.
import { pendingLaunchIDs, pendingLaunchText } from "../launchPending.js";
import { requestCount } from "../ledger/counts.js";
import { isSuperseded } from "../service/errors.js";

const REFUSALS = {
  run_active: "Cancel the run before deleting it",
  template_has_active_run: "Cancel the template's runs before deleting it",
};
const CHANGED = { run: "The run changed", template: "The template's runs changed" };

/**
 * The toast for a `kind` ("run" or "template") delete that stopped, from
 * planDelete's rejection ({ error }) or its confirm()'s outcome
 * (stores/armoryDeletion.js): { kind, message }, and `error` to add to the
 * message when it failed. Requests already deleted are always named. Null for
 * a superseded delete, or one that worked.
 */
export function deletionFailure(kind, { error, deleted = 0, requestsFailed = false }) {
  if (!error || isSuperseded(error)) return null;
  const gone = deleted ? `Deleted ${requestCount(deleted)}, but not the ${kind}` : "";
  const launching = pendingLaunchIDs(error);
  if (launching) {
    const text = pendingLaunchText(launching.length, gone ? null : "deleted");
    return { kind: "warning", message: gone ? `${gone}. ${text}` : text };
  }
  const refusal = error.code === "runs_changed" ? `${CHANGED[kind]}. Delete it again` : REFUSALS[error.code];
  if (refusal) return { kind: gone ? "warning" : "neutral", message: gone ? `${gone}. ${refusal}` : refusal };
  return { kind: "error", message: gone || `Failed to delete the ${kind}${requestsFailed ? "'s requests" : ""}`, error };
}
