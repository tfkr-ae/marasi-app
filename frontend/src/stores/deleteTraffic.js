// The one way the app deletes requests from the project: the Ledger's own
// delete, and an Armory run's or template's requests with it.
import { launchpadStore } from "./launchpadStore.js";
import { ledgerStore } from "./ledgerStore.js";
import { sitemapStore } from "./sitemapStore.js";

/**
 * Deletes the pairs of `selection` (in Marasi's shape) from the project. The
 * Ledger, its drawer, the launchpads and the sitemap drop them at once.
 * Resolves to how many went.
 */
export async function deleteTraffic(selection) {
  const count = await ledgerStore.deleteFromProject(selection);
  launchpadStore.populate().catch((err) => console.error("Refreshing launchpads failed:", err));
  sitemapStore.reload();
  return count;
}
