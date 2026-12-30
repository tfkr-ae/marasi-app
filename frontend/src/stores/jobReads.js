// What the Ledger and sitemap read again once the background jobs behind
// them finish. jobsStore.js binds it to the app's stores.

/**
 * `ledger` and `sitemap` read again for a finished job group (JOB_GROUPS in
 * createJobsStore.js), keeping the view where it is.
 */
export function createJobReads({ ledger, sitemap }) {
  return (group) => {
    if (group === "index") ledger.refresh();
    if (group === "sitemap") sitemap.reload();
    // Until older pairs' sources were recorded, reads that hide a source
    // could still list some of them, and counts could include them.
    if (group === "sources") {
      ledger.forgetCount();
      ledger.refresh();
      ledger.loadTypeCounts();
      sitemap.reload();
    }
  };
}
