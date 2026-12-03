// How a single Forward or Drop reports, on the Checkpoint page and in the
// Messages modal's Checkpoint tab: a toast for the outcome the store
// returned, or for why the call failed. Pure, so it loads under node --test.
import { isSuperseded } from "../service/errors.js";

// [message, toast kind] (lib/toasts.js) by the store's forward or drop result.
const OUTCOMES = {
  // The edit didn't parse; the workspace shows why.
  unparsed: ["Edit doesn't parse", "neutral"],
  // Marasi refused the edit or the drop; the workspace shows its reason.
  refused: ["Refused by Marasi", "warning"],
  // The item had already left; it is removed.
  gone: ["Already gone", "warning"],
};

/**
 * Reports a failed Checkpoint call (`what`, such as "Forward") through
 * `toast(message, kind)`. A connection switch stopped it
 * (superseded): nothing to report.
 */
export function reportFailure(what, err, toast) {
  if (isSuperseded(err)) return;
  console.error(`${what} failed:`, err);
  toast(`${what} failed`, "error");
}

/**
 * Runs `run` (the store's forward or drop of one item) and reports its
 * outcome through `toast(message, kind)`. Resolves to the result, or
 * undefined when it failed.
 */
export async function settleItem(what, run, toast) {
  try {
    const result = await run();
    const outcome = OUTCOMES[result];
    if (outcome) toast(...outcome);
    return result;
  } catch (err) {
    reportFailure(what, err, toast);
    return undefined;
  }
}
