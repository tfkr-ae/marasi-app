// What Projects (ProjectModal.svelte) runs for a row's Rename, Duplicate
// and Delete, and what Escape undoes: pure, over the project store and the
// component's hooks, so node --test covers it (projectActions.test.js).
// The component only draws and dispatches.
//
//   createProjectActions({
//     store,           // projectStore: rename, duplicate, remove
//     list,            // lists the projects again -> Promise
//     done(message),   // a done toast
//     failed(message), // an error toast
//     busy(key|null),  // the row whose action runs, then null
//     select(key),     // selects a row
//   })
//
// One action runs at a time. Each says what it did, selects what it made
// and lists again; a refusal shows the service's message, and lists again
// when the project went or changed underneath. A superseded action (the
// client left the connection) says and lists nothing.
import { projectTarget } from "./projectApi.js";
import { copyName } from "./projectNames.js";
import { isSuperseded, serviceErrorMessage } from "../lib/service/errors.js";

// The refusals after which the list is out of date.
const stale = new Set(["project_not_found", "project_changed"]);

export function createProjectActions({ store, list, done, failed, busy = () => {}, select = () => {} }) {
  let running = null;

  // Runs `call()` for `row`: `status` is the store's answer for a success,
  // `message(result)` its toast, `failure` the fallback refusal text.
  // Resolves to the result's path, or null when it didn't happen.
  async function run(row, { call, status, message, failure, selects = false }) {
    if (running) return null;
    running = row.key;
    busy(row.key);
    try {
      const result = await call();
      if (result?.status !== status) return null;
      if (selects) select(result.path);
      done(message(result));
      await list();
      return result.path;
    } catch (error) {
      if (isSuperseded(error)) return null;
      failed(serviceErrorMessage(error, `${failure} ${row.project.name}`));
      if (stale.has(error?.code)) await list();
      return null;
    } finally {
      running = null;
      busy(null);
    }
  }

  return {
    /** Whether an action runs. */
    get busy() {
      return running !== null;
    },
    /** Renames the row's project to `name` (renameCheck's clean name) and selects it. */
    rename: (row, name) =>
      run(row, {
        call: () => store.rename(projectTarget(row.project), name),
        status: "renamed",
        message: (r) => `Renamed to ${r.name}`,
        failure: "Couldn't rename",
        selects: true,
      }),
    /** Copies the row's project in its folder under its first free -copy name (copyName), and selects the copy. */
    duplicate: (row, projects) =>
      run(row, {
        call: () => store.duplicate(projectTarget(row.project), copyName(projects, row.project)),
        status: "duplicated",
        message: (r) => `Duplicated as ${r.name}`,
        failure: "Couldn't duplicate",
        selects: true,
      }),
    /** Deletes the row's project; the caller confirmed first. */
    remove: (row) =>
      run(row, {
        call: () => store.remove(projectTarget(row.project)),
        status: "deleted",
        message: (r) => `Deleted ${r.name}`,
        failure: "Couldn't delete",
      }),
  };
}

/**
 * What Escape or Android's Back undoes next in Projects: the action sheet's
 * delete confirm ("keep"), the action sheet ("sheet"), a row's rename or
 * delete confirm ("edit"), else nothing, so Projects closes (null).
 */
export function backStep({ sheet = false, confirming = false, renaming = false, deleting = false } = {}) {
  if (sheet && confirming) return "keep";
  if (sheet) return "sheet";
  if (renaming || deleting) return "edit";
  return null;
}
