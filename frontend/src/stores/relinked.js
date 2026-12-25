// Bulk link changes reread the Logbook lists immediately, so a menu's
// checkmarks are right the next time it opens without waiting for the
// traffic.changed settle timer. The Ledger and Launchpad stores' API mappings
// share it.
import { logbookStore } from "./logbookStore.js";

/**
 * Waits for a bulk call, then rereads the Logbook's lists. Resolves to the
 * call's count.
 */
export async function relinked(call) {
  const count = await call;
  logbookStore.populate().catch((err) => console.error("Rereading links failed:", err));
  return count;
}
