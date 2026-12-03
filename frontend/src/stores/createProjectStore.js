// The project store: which project the app has loaded, and opening another
// one on the service with the opening screen's state (lib/openProgress.js).
// It takes its api as an argument (projectApi.js builds it), so node --test
// runs it with a fake service client:
//
//   bind() -> link                   the service client bound to its
//                                    connection now (client.js)
//   heldCheckpointIDs(link) -> [id]  GET /checkpoint
//   confirmSwitch() -> bool          the native unsaved-work prompt (Go)
//   open({name} | {path}, link) -> path  POST /project/open
//   listProjects() -> {projects: [{name, path, modifiedAt, size, pairs}], manages}
//   loadProject(path, part, live)    the app's full load; part(signal);
//                                    it stops once live() is false
//   onProjectEvent(handler) -> stop  the service's project.* events
//   renameProject(target, newName, link) -> {name, project}
//                                    POST /project/rename
//   duplicateProject(target, newName, link) -> {name, project}
//                                    POST /project/duplicate
//   renameRecentProject(path, name, newPath)  the active connection's
//                                    recent project moves (Go)
//   deleteProject(target, link) -> {name, project}
//                                    POST /project/delete
//   removeRecentProject(path)        the active connection's recent
//                                    project goes (Go)
//
// The service waits for held Checkpoint items instead of refusing, so the
// store refuses first, as the app always has. A failed open leaves the
// service's project as it was, so the loaded project stays.
//
// Each open, reload and loadService is a run, bound to the service client's
// connection when it begins. A newer run supersedes it, and so do the
// caller's `current()` turning false and the client moving to another
// connection (a switch; leave() too). Its service calls go through its
// link, so a call it outlived is superseded unsent.
// After each await a superseded run changes nothing (the opening screen,
// `loaded`, `generation`, a failure) and resolves to `{status:
// "superseded"}`; its load stops before the next store. Its opening screen
// closes when it ends, unless a newer run's screen has taken over.
//
// `follow` keeps a standing project.* listener for opens another client
// (the Marasi CLI, another app) starts: it shows the opening screen and
// hands the opened project on, since loading it asks first.
//
// `followChanges` keeps another for the renames, duplicates and deletes
// another client makes: the active connection's recent projects follow
// them, then `onChanged` watchers (an open Projects) hear.
import { get, writable } from "svelte/store";
import { isSuperseded } from "../lib/service/errors.js";
import { boundAction } from "../lib/service/boundAction.js";
import {
  loadPart,
  openingFor,
  openingScreen,
  projectName,
  withFailed,
  withLoadPart,
  withOpened,
  withProjectEvent,
  withRecents,
  withSwitched,
} from "../lib/openProgress.js";

// The opening screen waits this long once an open is underway before it
// shows, so quick switches stay instant.
const openingDelay = 300;

// The service's events for projects changed in place.
const changeEvents = new Set(["project.renamed", "project.duplicated", "project.deleted"]);

const projectAt = (path) => ({ name: projectName(path), path });

export function createProjectStore(api, timers = globalThis) {
  const store = writable({
    // The open in progress (openProgress.js state), or null.
    opening: null,
    // Whether the opening screen is up: slow opens and failures.
    shown: false,
    // The project the app has loaded, `{name, path}`, or null until the
    // first one has.
    loaded: null,
    // Bumped after each switch's load, so the pages mount afresh.
    generation: 0,
    // The part of the project loadService waits on, `{index, label}`
    // (openProgress.js loadPart), or null: the start screen names it.
    startupPart: null,
  });
  const patch = (next) => store.update((state) => ({ ...state, ...next }));
  const updateOpening = (change) =>
    store.update((state) => (state.opening ? { ...state, opening: change(state.opening) } : state));
  let lastTarget = null;
  // The live() of the run whose open or reload is under way, or null: its
  // events aren't another client's. A superseded run's events are.
  let own = null;
  // Another client's open the screen follows: {path, timer, due (the
  // delay passed), held (the service waits for Checkpoint items)}.
  let followed = null;
  // The latest run, and the run whose opening screen shows (0: none).
  let latest = 0;
  let screenOf = 0;
  const superseded = { status: "superseded" };
  // The handlers `onChanged` registered.
  const watchers = new Set();

  // Begins a run: `live()` holds while no newer run has begun, the
  // caller's `current()` holds, and the client is on the connection it was
  // on (`link`).
  function claim(current = () => true) {
    const run = ++latest;
    const link = api.bind?.();
    return { run, link, live: () => run === latest && current() && (link?.live() ?? true) };
  }

  function fail(error) {
    const failed = get(store).opening && withFailed(get(store).opening, error);
    patch({ opening: failed, shown: true });
    api
      .listProjects()
      .then(({ projects }) => updateOpening((state) => (state === failed ? withRecents(state, projects) : state)))
      .catch((err) => console.error("Listing projects failed:", err));
    return { status: "failed", error };
  }

  /**
   * Opens `target`, `{name}` or `{path}`, and loads it. Resolves to
   * `{status: "opened", project}`, `{status: "held", ids}` (refused over held
   * Checkpoint items), `{status: "cancelled"}` (at the prompt),
   * `{status: "failed", error}` (the opening screen shows why) or
   * `{status: "superseded"}`.
   */
  async function open(target) {
    lastTarget = target;
    const { run, link, live } = claim();
    let held;
    try {
      held = await api.heldCheckpointIDs(link);
    } catch (error) {
      if (!live() || isSuperseded(error)) return superseded;
      throw error;
    }
    if (!live()) return superseded;
    if (held.length) return { status: "held", ids: held };
    const agreed = await api.confirmSwitch();
    if (!live()) return superseded;
    if (!agreed) return { status: "cancelled" };

    const name = target.name ?? projectName(target.path);
    const finish = begin(name, target.path ?? null, run, live);
    try {
      let path;
      try {
        path = await api.open(target, link);
      } catch (error) {
        return live() && !isSuperseded(error) ? fail(error) : superseded;
      }
      if (!live()) return superseded;
      return await load(path, live);
    } finally {
      finish();
    }
  }

  // Shows run `run`'s opening state for `name` (the screen waits
  // openingDelay), and follows the service's project events while `live()`.
  // Returns the function that stops, which closes the screen when the run
  // was superseded and the screen is still its own.
  function begin(name, path, run, live) {
    own = live;
    endFollowed();
    const current = get(store).loaded;
    screenOf = run;
    patch({
      opening: openingFor({ name, path, current, scratchpad: name === "scratchpad" }),
      shown: current === null,
      startupPart: null,
    });
    const timer = timers.setTimeout(() => live() && patch({ shown: true }), openingDelay);
    const stopEvents = api.onProjectEvent(
      (event, data) => live() && updateOpening((state) => withProjectEvent(state, event, data)),
    );
    return () => {
      if (own === live) own = null;
      stopEvents();
      timers.clearTimeout(timer);
      if (!live() && screenOf === run) {
        screenOf = 0;
        patch({ opening: null, shown: false });
      }
    };
  }

  // Stops following another client's open; `close` takes its screen down.
  function endFollowed({ close = false } = {}) {
    if (!followed) return;
    timers.clearTimeout(followed.timer);
    followed = null;
    if (close) patch({ opening: null, shown: false });
  }

  /**
   * Follows the service's project events for opens the app didn't start,
   * until the returned function is called. The opening screen shows as for
   * the app's own opens; `opened(path)` hands on a project the service
   * opened instead of the loaded one, whose load (after the unsaved-work
   * prompt) is the connection store's, and `failed(name, error)` reports an
   * open that failed, after which the service keeps the loaded project.
   */
  function follow({ opened = () => {}, failed = () => {} } = {}) {
    return api.onProjectEvent((event, data) => {
      // A rename, duplicate or delete is followChanges'.
      if (changeEvents.has(event)) return;
      const path = typeof data?.project === "string" ? data.project : null;
      const { loaded, opening } = get(store);
      if (own?.() || !path || !loaded) return;
      // A late event of the app's own failed open, whose screen still
      // shows. A failed open never sends project.opened.
      const ours = opening && (opening.path ? opening.path === path : opening.name === projectName(path));
      if (!followed && ours && event !== "project.opened") return;
      if (path === loaded.path) {
        if (event === "project.opened") endFollowed({ close: true });
        return;
      }
      if (event === "project.opening_failed") {
        if (followed?.path === path) endFollowed({ close: true });
        failed(projectName(path), data.error ?? "");
        return;
      }
      if (followed?.path !== path) {
        endFollowed();
        screenOf = 0;
        patch({ opening: openingFor({ name: projectName(path), path, current: loaded }), shown: false });
        const entry = { path, held: false, due: false, timer: null };
        entry.timer = timers.setTimeout(() => {
          entry.due = true;
          if (followed === entry && !entry.held) patch({ shown: true });
        }, openingDelay);
        followed = entry;
      }
      if (event === "project.waiting") {
        // The service waits for items the app holds in Checkpoint, which
        // the screen would cover: it stays down until they're released.
        followed.held = (data.waiting_for ?? []).some((wait) => wait.kind === "checkpoint");
        if (followed.held) patch({ shown: false });
        else if (followed.due) patch({ shown: true });
      }
      updateOpening((state) => withProjectEvent(state, event, data));
      if (event === "project.opened") opened(path);
    });
  }

  // Loads the project the service switched to, at `path`, and remounts the
  // pages, while `live()`.
  async function load(path, live) {
    const remount = () => store.update((state) => ({ ...state, generation: state.generation + 1 }));
    updateOpening((state) => withSwitched({ ...state, path }));
    try {
      await api.loadProject(path, (signal) => live() && updateOpening((state) => withLoadPart(state, signal)), live);
    } catch (error) {
      if (!live()) return superseded;
      remount();
      return fail(error);
    }
    if (!live()) return superseded;
    remount();
    const { opening } = get(store);
    const project = (opening && openingScreen(withOpened(opening)).opened) ?? projectAt(path);
    screenOf = 0;
    patch({ opening: null, shown: false, loaded: project });
    return { status: "opened", project };
  }

  /**
   * Loads afresh the project the service has open at `path`, as after a
   * switch, with no open and no prompt: the connection store's reconnect
   * found another project or a restarted service, and asked already.
   * `current()` false supersedes it, as a newer run does.
   */
  async function reload(path, { current } = {}) {
    lastTarget = { path };
    const { run, live } = claim(current);
    const finish = begin(projectName(path), path, run, live);
    try {
      return await load(path, live);
    } finally {
      finish();
    }
  }

  /**
   * Loads the service's project at `path` on connecting, with no opening
   * screen and no remount, then records it as loaded. Resolves to the
   * project, or `{status: "superseded"}` when a newer run began or
   * `current()` turned false first.
   */
  async function loadService(path, { current } = {}) {
    const { live } = claim(current);
    patch({ startupPart: null });
    // projectData reports the part of the first store still loading, so
    // the latest is the one the load waits on. Unlike the opening screen's,
    // it can move back: stores register in no part order.
    const part = (signal) => {
      const next = loadPart(signal);
      if (live() && next) patch({ startupPart: next });
    };
    try {
      await api.loadProject(path, part, live);
    } catch (error) {
      if (!live()) return superseded;
      throw error;
    } finally {
      if (live()) patch({ startupPart: null });
    }
    if (!live()) return superseded;
    const project = projectAt(path);
    patch({ loaded: project });
    return project;
  }

  // Runs `steps(action)`, an action bound to the connection now
  // (boundAction.js, with its `link` for the calls); resolves to null once
  // the client left that connection.
  async function bound(steps) {
    const link = api.bind();
    const action = { ...boundAction(link), link };
    try {
      return await steps(action);
    } catch (error) {
      if (isSuperseded(error)) return null;
      throw error;
    }
  }

  return {
    subscribe: store.subscribe,
    /** Records the service's project, at `path`, as loaded (on connecting). */
    loaded(path) {
      const project = projectAt(path);
      patch({ loaded: project });
      return project;
    },
    open,
    reload,
    loadService,
    follow,
    /**
     * Follows the renames, duplicates and deletes the service reports,
     * another client's or the app's own, until the returned function is
     * called: a rename moves the active connection's recent project and a
     * delete drops it (writes that change nothing for one already moved),
     * then each `onChanged` handler gets the event's name.
     */
    followChanges() {
      return api.onProjectEvent(async (event, data) => {
        if (!changeEvents.has(event) || typeof data?.project !== "string") return;
        try {
          if (event === "project.renamed") await api.renameRecentProject(data.project, data.new_name, data.new_project);
          if (event === "project.deleted") await api.removeRecentProject(data.project);
        } catch (err) {
          console.error("Updating the recent projects failed:", err);
        }
        for (const handler of [...watchers]) handler(event, data);
      });
    },
    /**
     * Calls `handler(event, data)` after each change `followChanges`
     * follows; returns the function that stops.
     */
    onChanged(handler) {
      watchers.add(handler);
      return () => watchers.delete(handler);
    },
    /**
     * Leaves the connection (a new connection session began): every run
     * is superseded, the opening screen and a followed open close, and
     * Try again has nothing to re-run.
     */
    leave() {
      latest++;
      lastTarget = null;
      endFollowed();
      screenOf = 0;
      patch({ opening: null, shown: false, startupPart: null });
    },
    /** Re-runs the last open, for the opening screen's Try again. */
    retry: () => (lastTarget ? open(lastTarget) : Promise.resolve(null)),
    /**
     * Stays in the project still open after a failed open, and closes the
     * screen. When the target opened but didn't load, that's the target.
     */
    stay() {
      endFollowed();
      screenOf = 0;
      const current = get(store).opening?.current;
      patch({ opening: null, shown: false, ...(current ? { loaded: current } : {}) });
    },
    /**
     * Closes the screen following another client's open, when the
     * unsaved-work prompt kept the pages on the loaded project.
     */
    closeFollowed: () => endFollowed({ close: true }),
    /** The ids of the items Checkpoint holds, which refuse a switch. */
    held: () => api.heldCheckpointIDs(),
    /** The projects to offer and whether the service manages them (`listProjects`). */
    list: () => api.listProjects(),
    named: () => api.namedProjects(),
    /**
     * Renames `target` (`projectTarget`) to `newName` on the service, then
     * moves the active connection's recent project with it. Resolves to
     * `{status: "renamed", name, path}`, or `{status: "superseded"}` once
     * the client left the connection; rejects with the service's coded
     * refusal.
     */
    async rename(target, newName) {
      const renamed = await bound((action) => action.step(() => api.renameProject(target, newName, action.link)));
      if (!renamed) return superseded;
      const from = target.path ?? null;
      if (from) {
        await api
          .renameRecentProject(from, renamed.name, renamed.project)
          .catch((err) => console.error("Renaming the recent project failed:", err));
      }
      return { status: "renamed", name: renamed.name, path: renamed.project };
    },
    /**
     * Copies `target` (`projectTarget`) to a project named `newName` on the
     * service. Resolves to `{status: "duplicated", name, path}` of the copy,
     * or `{status: "superseded"}` once the client left the connection;
     * rejects with the service's coded refusal.
     */
    async duplicate(target, newName) {
      const copy = await bound((action) => action.step(() => api.duplicateProject(target, newName, action.link)));
      if (!copy) return superseded;
      return { status: "duplicated", name: copy.name, path: copy.project };
    },
    /**
     * Deletes `target` (`projectTarget`) on the service, then drops the
     * active connection's recent project. Resolves to `{status: "deleted",
     * name, path}`, or `{status: "superseded"}` once the client left the
     * connection; rejects with the service's coded refusal. The service
     * doesn't ask, so the caller confirms first.
     */
    async remove(target) {
      const deleted = await bound((action) => action.step(() => api.deleteProject(target, action.link)));
      if (!deleted) return superseded;
      const path = deleted.project ?? target.path ?? null;
      if (path) {
        await api.removeRecentProject(path).catch((err) => console.error("Removing the recent project failed:", err));
      }
      return { status: "deleted", name: deleted.name, path };
    },
  };
}
