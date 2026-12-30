// Deleting an Armory run or template with every request it sent: what
// armoryStore.planDelete does for both. It deletes only what was confirmed,
// and refuses rather than guess when that has changed.
import { isSuperseded, ServiceError } from "../lib/service/errors.js";
import { isActiveRun } from "./armoryApi.js";
import { wholeRunSelection } from "./createArmoryRunTraffic.js";

const refusal = (code) => new ServiceError(`deleting: ${code}`, { code, ids: [] });

/**
 * Reads the runs a delete covers and counts what they sent, for its
 * confirmation. Resolves to { counts, confirm }: `counts` has the Ledger's
 * deletionCounts for each run, and `confirm()` deletes what was counted.
 * Rejects with `activeCode` while a run is active, or with the first failure.
 *
 * - `action` (boundAction.js) ends the whole delete, dialog included, with a
 *   superseded error when the connection or project changes.
 * - `readRuns()` reads the runs afresh, `newestPair(runId)` the project's
 *   newest pair id ("" for none), `remove()` deletes the run or template, and
 *   `forget()` drops it from the store.
 * - `countRequests(selection)` and `deleteRequests(selection)` are the
 *   Ledger's deletionCounts and deleteTraffic.
 * - `onRequestsDeleted(runIds)` hears which runs' requests went when the
 *   delete then stopped.
 *
 * `confirm()` resolves to { error, deleted, requestsFailed }: `error` is null
 * once all of it went, and otherwise the run or template is still there, so
 * deleting it again finishes the job. `deleted` is how many requests went, and
 * `requestsFailed` whether it stopped while deleting them. Before each run's
 * requests and before the record itself it reads the runs again, and stops
 * with `activeCode` or runs_changed when they aren't as confirmed.
 */
export async function planDeletion({
  action,
  activeCode,
  readRuns,
  newestPair,
  remove,
  forget,
  countRequests,
  deleteRequests,
  onRequestsDeleted,
}) {
  async function readIdle() {
    const runs = await action.step(readRuns);
    if (runs.some(isActiveRun)) throw refusal(activeCode);
    return runs;
  }

  const runs = await readIdle();
  // Read after the runs, so it covers every request their progress counts.
  const asOf = runs.length ? await action.step(() => newestPair(runs[0].ID)) : "";
  const selections = new Map(runs.map((run) => [run.ID, wholeRunSelection(run.ID, asOf)]));
  const counts = await action.step(() =>
    Promise.all(asOf ? [...selections.values()].map(countRequests) : runs.map(() => ({ count: 0, capped: false, evidence: 0 }))),
  );

  async function confirm() {
    // The requests each run should still have.
    const entries = new Map(runs.map((run) => [run.ID, run.Progress.Entries]));
    const emptied = [];
    let deleted = 0;
    let deleting = false;
    const check = async () => {
      const now = await readIdle();
      if (now.length !== entries.size || now.some((run) => run.Progress.Entries !== entries.get(run.ID))) {
        throw refusal("runs_changed");
      }
    };
    try {
      for (const [id, selection] of asOf ? selections : []) {
        await check();
        deleting = true;
        const count = await action.step(() => deleteRequests(selection));
        deleting = false;
        deleted += count;
        entries.set(id, Math.max(0, entries.get(id) - count));
        emptied.push(id);
      }
      await check();
      await action.step(remove);
      forget();
      return { error: null, deleted };
    } catch (error) {
      if (!isSuperseded(error)) {
        // Marasi's own refusal: the runs moved on since the check.
        if (error?.code === activeCode) await readRuns().catch(() => {});
        await onRequestsDeleted(emptied);
      }
      return { error, deleted, requestsFailed: deleting };
    }
  }

  return { counts, confirm };
}
