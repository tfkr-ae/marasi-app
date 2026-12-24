// The app's sitemap store over the service client, following the Ledger
// store. The logic lives in createSitemapStore.js and the API shapes in
// sitemapApi.js.
import { service } from "../lib/service/index.js";
import { derived } from "svelte/store";
import { createSitemapStore, sitemapWindow } from "./createSitemapStore.js";
import { mobile, phoneWidth } from "../lib/platform.js";
import { createSitemapApi } from "./sitemapApi.js";
import { FLUSH_INTERVAL_MS } from "./createLedgerStore.js";
import { contentTypeExclusion, ledgerStore } from "./ledgerStore";
import { toRequestEvent, toResponseEvent } from "./trafficApi.js";
import { projectData } from "./projectData.js";
import { loadSignals } from "../lib/openProgress.js";

export { hostCountLabel, sitemapRows, sitemapScope, STEP } from "./createSitemapStore.js";

export const sitemapStore = createSitemapStore(createSitemapApi(service, { exclusion: contentTypeExclusion }));

// The sitemap reads once the Ledger's context is ready (below), so a load
// only clears it; a resync reads the open levels again in place.
projectData.register("sitemap", {
  signal: loadSignals.traffic,
  clear: sitemapStore.clear,
  load: async () => {},
  resync: () => sitemapStore.reload(),
});

// The layout sets how many children a level shows at first; folding or
// unfolding the iPhone Duo changes it in place.
derived([mobile, phoneWidth], ([$mobile, $phoneWidth]) => sitemapWindow({ mobile: $mobile, phoneWidth: $phoneWidth })).subscribe(
  sitemapStore.setWindow,
);

let flushTimer = null;
function scheduleFlush() {
  if (flushTimer !== null || typeof window === "undefined") return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    sitemapStore.flush();
  }, FLUSH_INTERVAL_MS);
}

service.on("traffic.request", (data) => {
  sitemapStore.onRequest(toRequestEvent(data));
  scheduleFlush();
});
service.on("traffic.response", (data) => {
  sitemapStore.onResponse(toResponseEvent(data));
  scheduleFlush();
});
// A rebuild, another client's delete, or a scope change: the open levels read again.
service.on("sitemap.changed", sitemapStore.onChanged);
service.on("scope.updated", sitemapStore.onChanged);

// The running query, its results' as_of and the exclusion, which each read
// passes along. The sitemap waits for the ledger's first rows, so it never
// delays them, and for the project's exclusion. Guarded so unrelated ledger
// updates (selection, layout, counts, scroll) never invoke setContext.
let lastCtxQuery = null;
let lastCtxAsOf = null;
let lastCtxExclusion = null;
let lastCtxReady = null;
ledgerStore.subscribe((state) => {
  const query = state.query.ranQuery;
  const asOf = state.results.asOf;
  const exclusion = state.exclusion;
  const ready = !state.results.loading && state.exclusionLoaded;
  if (
    query === lastCtxQuery &&
    (!query || asOf === lastCtxAsOf) &&
    exclusion === lastCtxExclusion &&
    ready === lastCtxReady
  ) {
    return;
  }
  lastCtxQuery = query;
  lastCtxAsOf = asOf;
  lastCtxExclusion = exclusion;
  lastCtxReady = ready;
  sitemapStore.setContext({ query, asOf, exclusion, ready });
});
