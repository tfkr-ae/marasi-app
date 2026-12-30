// Pure helper for Ledger's Marks menu Intercepted count: reuses Home's O(1)
// dashboard counter when the Ledger hides no content type or source, refreshing it
// first if traffic arrived while Home was hidden.
import { get } from "svelte/store";

export const INTERCEPTED_TERM = "metadata.intercepted = true";
const MAX_TRAFFIC_COUNT = 100000;

export async function countInterceptedMark(query, options, { ledger, home }) {
  if (query === INTERCEPTED_TERM) {
    const state = get(ledger);
    const hidesNothing =
      state.exclusionLoaded &&
      !state.exclusionFailed &&
      !state.sourcesFailed &&
      state.exclusion.length === 0 &&
      state.sourceExclusion.length === 0;
    if (hidesNothing) {
      if (home.isDashboardStale?.()) {
        try {
          await home.refreshIntercepted?.();
        } catch {}
      }
      const dashboard = get(home).dashboard;
      if (dashboard?.interceptedComplete && !home.isDashboardStale?.()) {
        const n = dashboard.intercepted ?? 0;
        return { count: Math.min(n, MAX_TRAFFIC_COUNT), capped: n > MAX_TRAFFIC_COUNT };
      }
    }
  }
  return ledger.countQuery(query, options);
}
