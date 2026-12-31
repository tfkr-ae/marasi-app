// The Armory's store over the service client. The logic is in
// createArmoryStore.js and the API shapes in armoryApi.js; this file binds
// them to the app's client, routes the stream's events to the store, and
// keeps Go's quit and switch guard told about the active runs.
import {
  ArmoryRunsCancelled,
  SetActiveArmoryRunCount,
} from "../lib/bindings/github.com/tfkr-ae/marasi-app/app.js";
import { on } from "../lib/runtime.js";
import { service } from "../lib/service/index.js";
import { loadSignals } from "../lib/openProgress.js";
import { select } from "../lib/storeSelect.js";
import { createArmoryApi } from "./armoryApi.js";
import { toRequestEvent, toResponseEvent } from "./trafficApi.js";
import { activeRunIdsOf, createArmoryStore } from "./createArmoryStore.js";
import { projectData } from "./projectData.js";

export { activeCountsOf, drawerShareOf } from "./createArmoryStore.js";

/** How often buffered request and response events reach the run's rows. */
const RUN_TRAFFIC_FLUSH_MS = 200;

export const armoryStore = createArmoryStore(createArmoryApi(service));

let hasOpenRun = false;
armoryStore.runTraffic.subscribe((state) => {
  hasOpenRun = state.runId != null;
});
let flushTimer = null;
function scheduleRunTrafficFlush() {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (armoryStore.runTraffic.flush()) scheduleRunTrafficFlush();
  }, RUN_TRAFFIC_FLUSH_MS);
}

projectData.register("armory", {
  signal: loadSignals.armory,
  clear: armoryStore.clear,
  hydrate: (bootstrap) => armoryStore.hydrateActiveRuns(bootstrap.active_armory_runs),
  load: armoryStore.populate,
  deferredLoad: armoryStore.loadDeferred,
  resync: armoryStore.resync,
  defer: "demand",
});

service.on("armory.template.created", armoryStore.onTemplate);
service.on("armory.template.updated", armoryStore.onTemplate);
service.on("armory.template.deleted", armoryStore.onTemplateDeleted);
service.on("armory.run.created", armoryStore.onRun);
service.on("armory.run.updated", armoryStore.onRun);
service.on("armory.run.deleted", armoryStore.onRunDeleted);
service.on("armory.failed_attempt.created", armoryStore.onFailedAttempt);
service.on("wordlist.added", armoryStore.onWordlists);
service.on("wordlist.removed", armoryStore.onWordlists);
service.on("traffic.request", (req) => {
  if (!hasOpenRun) return;
  armoryStore.runTraffic.onRequest(toRequestEvent(req));
  scheduleRunTrafficFlush();
});
service.on("traffic.response", (res) => {
  if (!hasOpenRun) return;
  armoryStore.runTraffic.onResponse(toResponseEvent(res));
  scheduleRunTrafficFlush();
});

// Go asks before quitting or switching the project while runs are active,
// so it needs their number; once the researcher goes ahead, it asks here
// for them to be cancelled (armory_guard.go).
select(armoryStore, (state) => activeRunIdsOf(state).length).subscribe((count) => {
  SetActiveArmoryRunCount(count).catch((err) => console.error("Reporting active Armory runs failed:", err));
});
on("armory-cancel-runs", () => {
  armoryStore
    .cancelActiveRuns()
    .then(
      () => "",
      (err) => String(err?.message ?? err),
    )
    .then((problem) => ArmoryRunsCancelled(problem))
    .catch((err) => console.error("Answering the Armory cancel failed:", err));
});
