// The app's background-jobs store over the service client. The logic lives
// in createJobsStore.js, the API shapes in jobsApi.js and what is read again
// in jobReads.js. When the Ledger or the sitemap reads incomplete results,
// the store polls the jobs and reloads that view once they finish, so its
// notice goes away.
import { service } from "../lib/service/index.js";
import { createJobsApi, progressJob } from "./jobsApi.js";
import { createJobsStore } from "./createJobsStore.js";
import { createJobReads } from "./jobReads.js";
import { projectData } from "./projectData.js";
import { loadSignals } from "../lib/openProgress.js";
import { ledgerStore } from "./ledgerStore";
import { sitemapStore } from "./sitemapStore";

export { groupBuilding, jobLabel, jobStatus } from "./createJobsStore.js";

export const jobsStore = createJobsStore(
  createJobsApi(service),
  { onFinished: createJobReads({ ledger: ledgerStore, sitemap: sitemapStore }) },
);

projectData.register("jobs", {
  signal: loadSignals.traffic,
  clear: jobsStore.clear,
  hydrate: (bootstrap) => jobsStore.hydrate(bootstrap.jobs),
  load: jobsStore.refresh,
});
// A finished job shows at once, without waiting for the next poll.
service.on("job.complete", jobsStore.onComplete);
// A running job's progress shows as it goes, as Settings → Maintenance lists it.
service.on("job.progress", (progress) => jobsStore.onProgress(progressJob(progress)));

ledgerStore.subscribe((state) => {
  if (!state.results.loading && state.results.indexComplete === false) jobsStore.watch("index");
});
sitemapStore.subscribe((state) => {
  if (state.complete === false) jobsStore.watch("sitemap");
});
