// The project store: which project the app has loaded, and opening another
// one on the service with the opening screen's state (lib/openProgress.js).
// It takes its api as an argument (projectApi.js builds it), so node --test
// runs it with a fake service client:
//
//   bind() -> link                   the service client bound to its
//                                    connection now (client.js)
//   heldCheckpointIDs(link) -> [id]  GET /checkpoint
//   openWebSockets(link) -> number   GET /service/status open_websockets (0 when absent)
//   confirmSwitch(openWS) -> bool    the native unsaved-work prompt (Go)
//   open({name} | {path}, link, {signal}) -> path  POST /project/open;
//                                    aborting it cancels the open
//   openProject(link) -> path        the project the service has open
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
// An open asks first (Checkpoint, unsaved work) and becomes a run only once
// both let it through, so a refused one leaves an open under way alone. The
// run it overtakes has its POST /project/open cancelled: the service then
// keeps the project it had, or had already switched. Either way it takes the
// next open after that one ends, so the last open chosen wins. When that one
// fails, the service is asked which project it ended on.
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
import {
  loadPart,
  openingFor,
  projectName,
  withFailed,
  withLoadPart,
  withProjectEvent,
  withRecents,
  withSwitched,
} from "../lib/openProgress.js";

// The opening screen waits this long once an open is underway before it
// shows, so quick switches stay instant.
const openingDelay = 300;

// The service's events for projects changed in place.
const changeEvents = new Set(["project.renamed", "project.duplicated", "project.deleted"]);

// Whether `event` says the service waits for items held in Checkpoint.
const waitsForCheckpoint = (event, data) =>
  event === "project.waiting" && (data?.waiting_for ?? []).some((wait) => wait.kind === "checkpoint");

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
  // The latest open to ask, and the latest run's AbortController.
  let asked = 0;
  let running = null;
  // A run overtook another open since the last load ended, so the service's
  // project may not be the loaded one.
  let unsettled = false;
  // The path of a load that hasn't ended: the stores are part way to it.
  let loading = null;
  // The project to load on stay(), when the service isn't on the loaded one.
  let behind = null;
  // The overtaken opens, `{name, path}` in order, whose last event is due.
  let overtaken = [];
  // The project another client opened while a run was under way, or before
  // the first load ended, or null: it is handed on once that ends.
  let meanwhile = null;
  let handOn = () => {};
  // Whether uncover() took the own open's screen down.
  let uncovered = false;
  const superseded = { status: "superseded" };
  // The handlers `onChanged` registered.
  const watchers = new Set();

  // Begins a run: `live()` holds while no newer run has begun, the
  // caller's `current()` holds, and the client is on the connection it was
  // on (`link`). It cancels the open the last run was waiting on.
  function claim(current = () => true, link = api.bind?.()) {
    const run = ++latest;
    asked++;
    running?.abort();
    running = new AbortController();
    behind = null;
    return { run, link, signal: running.signal, live: () => run === latest && current() && (link?.live() ?? true) };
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
   * `{status: "failed", error}` (the opening screen shows why),
   * `{status: "opening"}` (that project is opening already) or
   * `{status: "superseded"}`.
   */
  async function open(target) {
    if (own?.() && isOpening(target)) return { status: "opening" };
    const link = api.bind?.();
    const ask = ++asked;
    const asking = () => ask === asked && (link?.live() ?? true);
    let held;
    try {
      held = await api.heldCheckpointIDs(link);
    } catch (error) {
      if (!asking() || isSuperseded(error)) return superseded;
      throw error;
    }
    if (!asking()) return superseded;
    if (held.length) return { status: "held", ids: held };
    let openWebSockets = 0;
    if (api.openWebSockets) {
      try {
        openWebSockets = await api.openWebSockets(link);
      } catch (error) {
        if (!asking() || isSuperseded(error)) return superseded;
        console.error("Reading open WebSockets failed:", error);
      }
    }
    if (!asking()) return superseded;
    const agreed = await api.confirmSwitch(openWebSockets);
    if (!asking()) return superseded;
    if (!agreed) return { status: "cancelled" };

    lastTarget = target;
    const after = own?.() || followed ? get(store).opening : null;
    if (after) {
      unsettled = true;
      overtaken.push({ name: after.name, path: after.path });
    }
    const { run, signal, live } = claim(undefined, link);
    const name = target.name ?? projectName(target.path);
    const finish = begin(name, target.path ?? null, run, live, after?.name);
    try {
      let path;
      try {
        path = await api.open(target, link, { signal });
      } catch (error) {
        if (!live() || isSuperseded(error)) return superseded;
        const now = unsettled ? await servicePath(link) : null;
        if (!live()) return superseded;
        const failed = fail(error);
        if (now && (now !== get(store).loaded?.path || loading)) {
          behind = now;
          updateOpening((state) => ({ ...state, current: projectAt(now) }));
        }
        return failed;
      }
      if (!live()) return superseded;
      return await load(path, live);
    } finally {
      finish();
    }
  }

  // Whether `target` is the project already opening.
  function isOpening(target) {
    if (!target.path) return lastTarget?.name === target.name;
    return get(store).opening?.path === target.path;
  }

  // The project the service has open, or the one last loading when it
  // doesn't say.
  async function servicePath(link) {
    try {
      return await api.openProject(link);
    } catch (error) {
      console.error("Reading the service's project failed:", error);
      return loading;
    }
  }

  // Shows run `run`'s opening state for `name` (the screen waits
  // openingDelay; `after` names the open it overtook), and follows the service's project events while `live()`.
  // Returns the function that stops, which closes the screen when the run
  // was superseded and the screen is still its own.
  function begin(name, path, run, live, after = null) {
    own = live;
    uncovered = false;
    endFollowed();
    const current = get(store).loaded;
    screenOf = run;
    patch({
      opening: openingFor({ name, path, current, scratchpad: name === "scratchpad", after }),
      // Already up when it overtakes an open whose screen shows.
      shown: current === null || (after !== null && get(store).shown),
      startupPart: null,
    });
    const timer = timers.setTimeout(() => live() && !uncovered && patch({ shown: true }), openingDelay);
    const stopEvents = api.onProjectEvent((event, data) => {
      if (!live()) return;
      const before = get(store).opening;
      updateOpening((state) => withProjectEvent(state, event, data));
      if (uncovered && get(store).opening !== before && !waitsForCheckpoint(event, data)) {
        uncovered = false;
        patch({ shown: true });
      }
    });
    return () => {
      if (own === live) own = null;
      if (live()) endMeanwhile();
      stopEvents();
      timers.clearTimeout(timer);
      if (!live() && screenOf === run) {
        screenOf = 0;
        patch({ opening: null, shown: false });
      }
    };
  }

  // Hands on the project another client opened meanwhile, unless it is the
  // one that loaded.
  function endMeanwhile() {
    const path = meanwhile;
    meanwhile = null;
    if (path && path !== get(store).loaded?.path) handOn(path);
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
   * open that failed, after which the service keeps the loaded project. One
   * opened while the app loads another is handed on after that.
   */
  function follow({ opened = () => {}, failed = () => {} } = {}) {
    handOn = opened;
    return api.onProjectEvent((event, data) => {
      // A rename, duplicate or delete is followChanges'.
      if (changeEvents.has(event)) return;
      const path = typeof data?.project === "string" ? data.project : null;
      if (endsOvertaken(event, path)) return;
      if (!path) return;
      const { loaded, opening } = get(store);
      const ours = opening && (opening.path ? opening.path === path : opening.name === projectName(path));
      if (own?.() || !loaded) {
        if (event === "project.opened") meanwhile = ours ? null : path;
        return;
      }
      // A late event of the app's own failed open, whose screen still
      // shows. A failed open never sends project.opened.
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
        followed.held = waitsForCheckpoint(event, data);
        if (followed.held) patch({ shown: false });
        else if (followed.due) patch({ shown: true });
      }
      updateOpening((state) => withProjectEvent(state, event, data));
      if (event === "project.opened") opened(path);
    });
  }

  // Whether `event` ends an open the app overtook. The service runs opens
  // one at a time, so any other open's end means the overtaken ones ended.
  function endsOvertaken(event, path) {
    if (event !== "project.opened" && event !== "project.opening_failed") return false;
    const at = overtaken.findIndex((o) => (o.path ? o.path === path : o.name === projectName(path ?? "")));
    overtaken = at < 0 ? [] : overtaken.slice(at + 1);
    return at >= 0;
  }

  // Loads the project the service switched to, at `path`, and remounts the
  // pages, while `live()`.
  async function load(path, live, { openEvents } = {}) {
    const remount = () => store.update((state) => ({ ...state, generation: state.generation + 1 }));
    updateOpening((state) => withSwitched({ ...state, path }));
    loading = path;
    try {
      await api.loadProject(
        path,
        (signal) => live() && updateOpening((state) => withLoadPart(state, signal)),
        live,
        { openEvents },
      );
    } catch (error) {
      if (!live()) return superseded;
      loadEnded();
      remount();
      return fail(error);
    }
    if (!live()) return superseded;
    loadEnded();
    remount();
    const project = projectAt(path);
    screenOf = 0;
    patch({ opening: null, shown: false, loaded: project });
    return { status: "opened", project };
  }

  // The stores are on the service's project, as far as they loaded.
  function loadEnded() {
    unsettled = false;
    loading = null;
  }

  /**
   * Loads afresh the project the service has open at `path`, as after a
   * switch, with no open and no prompt: the connection store's reconnect
   * found another project or a restarted service, and asked already.
   * `current()` false supersedes it, as a newer run does.
   */
  async function reload(path, { current, openEvents } = {}) {
    lastTarget = { path };
    const { run, live } = claim(current);
    const finish = begin(projectName(path), path, run, live);
    try {
      return await load(path, live, { openEvents });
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
  async function loadService(path, { current, openEvents } = {}) {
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
      await api.loadProject(path, part, live, { openEvents });
    } catch (error) {
      if (!live()) return superseded;
      throw error;
    } finally {
      if (live()) patch({ startupPart: null });
    }
    if (!live()) return superseded;
    const project = projectAt(path);
    patch({ loaded: project });
    endMeanwhile();
    return project;
  }

  // Runs `steps(link)` bound to the connection now (`api.bind()`); resolves
  // to null once the client left that connection.
  async function bound(steps) {
    try {
      return await steps(api.bind());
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
      asked++;
      running?.abort();
      lastTarget = null;
      loadEnded();
      behind = null;
      overtaken = [];
      meanwhile = null;
      endFollowed();
      screenOf = 0;
      patch({ opening: null, shown: false, startupPart: null });
    },
    /** Re-runs the last open, for the opening screen's Try again. */
    retry: () => (lastTarget ? open(lastTarget) : Promise.resolve(null)),
    /**
     * Stays in the project still open after a failed open, and closes the
     * screen. When the target opened but didn't load, that's the target.
     * When the service ended on a project the app hasn't loaded (an open
     * overtook that one, then failed), loads it: resolves as reload does,
     * else to null.
     */
    async stay() {
      if (behind) return reload(behind);
      endFollowed();
      screenOf = 0;
      const current = get(store).opening?.current;
      patch({ opening: null, shown: false, ...(current ? { loaded: current } : {}) });
      return null;
    },
    /**
     * Takes the opening screen down to reach the pages under it, while the
     * service waits for items held in Checkpoint. It returns once the open
     * goes on.
     */
    uncover() {
      if (!own?.()) return;
      uncovered = true;
      patch({ shown: false });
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
      const renamed = await bound((link) => api.renameProject(target, newName, link));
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
      const copy = await bound((link) => api.duplicateProject(target, newName, link));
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
      const deleted = await bound((link) => api.deleteProject(target, link));
      if (!deleted) return superseded;
      const path = deleted.project ?? target.path ?? null;
      if (path) {
        await api.removeRecentProject(path).catch((err) => console.error("Removing the recent project failed:", err));
      }
      return { status: "deleted", name: deleted.name, path };
    },
  };
}
