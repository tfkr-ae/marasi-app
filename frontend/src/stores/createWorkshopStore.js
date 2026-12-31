// Workshop Bench store: manages project & library snippets, local editor drafts,
// cancellable script runs + persisted Run History, live Bench hook status +
// bounded Live Feed + persisted Hook History, untrusted pending hook review,
// and Promote to Rig.
import { derived, get, writable } from "svelte/store";
import { latestRequest } from "../lib/latestRequest.js";
import { isSuperseded, serviceErrorMessage, superseded } from "../lib/service/errors.js";
import { buildPromoteRigPayload } from "../lib/workshop/promote.js";
import { toHookStatus, toLogEntry, toRun, toSnippet } from "./workshopApi.js";

/** Maximum live hook log lines held in memory for the Live Feed ring. */
export const MAX_LIVE_FEED = 500;
const MAX_RUNS = 100;
const MAX_SESSIONS = 50;
const READ_TRIES = 3;

const DETACHED_HOOK = Object.freeze({
  status: "detached",
  snippetId: null,
  snippetName: "",
  scope: "",
  codeDigest: "",
  code: "",
  hooks: [],
  session: null,
});

export const snippetKey = (scope, id) => `${scope}:${id}`;

function byUpdatedDesc(a, b) {
  return (b.updatedAt || "").localeCompare(a.updatedAt || "") || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

function upsertById(list, item, sortFn) {
  const next = [...list.filter((entry) => entry.id !== item.id), item];
  return sortFn ? next.sort(sortFn) : next;
}

function upsertRun(runs, run) {
  const index = runs.findIndex((r) => r.id === run.id);
  if (index >= 0) {
    const next = [...runs];
    next[index] = run;
    return next;
  }
  return [run, ...runs].slice(0, MAX_RUNS);
}

function upsertSession(sessions, session) {
  if (!session?.id) return sessions;
  const index = sessions.findIndex((s) => s.id === session.id);
  if (index >= 0) {
    const next = [...sessions];
    next[index] = session;
    return next;
  }
  return [session, ...sessions].slice(0, MAX_SESSIONS);
}

function defaultNewId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function findSnippet(state, key) {
  if (!key) return null;
  const [scope, ...rest] = key.split(":");
  const id = rest.join(":");
  const list = scope === "library" ? state.librarySnippets : state.projectSnippets;
  return list.find((s) => s.id === id) ?? null;
}

function pickSelected(state) {
  return (
    findSnippet(state, state.selectedKey) ??
    state.projectSnippets[0] ??
    state.librarySnippets[0] ??
    null
  );
}

export function createWorkshopStore(api, { newId = defaultNewId } = {}) {
  const initial = () => ({
    mode: "bench",
    loaded: false,
    project: null,
    projectSnippets: [],
    librarySnippets: [],
    selectedKey: null,
    drafts: {},
    runs: [],
    activeRun: null,
    stoppingRun: false,
    selectedRunId: null,
    hook: { ...DETACHED_HOOK },
    hookBusy: false,
    hookError: "",
    liveFeed: [],
    hookSessions: [],
    selectedSessionId: null,
    search: "",
    kindFilter: "all",
  });

  const store = writable(initial());
  const update = (fields) => store.update((state) => ({ ...state, ...fields }));

  let generation = 0;
  let watchers = 0;
  let pendingBench = null;
  const reads = { hook: latestRequest(), bench: latestRequest() };

  function applyHookStatus(nextHook) {
    store.update((state) => {
      const sameSession =
        nextHook.status === "attached" &&
        nextHook.session?.id &&
        state.hook.session?.id === nextHook.session.id;

      let liveFeed = state.liveFeed;
      if (nextHook.status === "attached") {
        const incomingLogs = nextHook.session?.logs ?? [];
        if (!sameSession) {
          liveFeed = incomingLogs.slice(-MAX_LIVE_FEED);
        } else if (incomingLogs.length > liveFeed.length) {
          liveFeed = incomingLogs.slice(-MAX_LIVE_FEED);
        }
      } else {
        liveFeed = [];
      }

      const hookSessions = nextHook.session
        ? upsertSession(state.hookSessions, nextHook.session)
        : state.hookSessions;

      return {
        ...state,
        hook: nextHook,
        hookError: "",
        liveFeed,
        hookSessions,
        selectedSessionId: state.selectedSessionId ?? nextHook.session?.id ?? hookSessions[0]?.id ?? null,
      };
    });
  }

  async function ensureProject(link) {
    const existing = get(store).project;
    if (existing?.token) return existing;
    const project = await api.project(link);
    return project;
  }

  // Reads project token + Bench hook status eagerly (for the rail dot).
  async function readHook({ same = false } = {}) {
    const run = generation;
    const latest = reads.hook.start();
    const live = () => run === generation && latest();
    const link = api.bind();
    for (let tries = 1; ; tries++) {
      try {
        const project = await api.project(link);
        if (!live()) return;
        const shown = get(store).project;
        if (same && shown && shown.path && shown.path !== project.path) return;
        const hook = await api.getHook(link, project.token);
        if (!live()) return;
        update({ project });
        applyHookStatus(hook);
        return;
      } catch (err) {
        if (!live() || isSuperseded(err)) return;
        if (err?.code !== "project_changed" || tries >= READ_TRIES) throw err;
      }
    }
  }

  // Reads all Bench lists (snippets, library snippets, run history, hook sessions, hook status).
  async function readBench({ same = false } = {}) {
    const run = generation;
    const latest = reads.bench.start();
    const live = () => run === generation && latest();
    const link = api.bind();
    for (let tries = 1; ; tries++) {
      try {
        const project = await api.project(link);
        if (!live()) return;
        const shown = get(store).project;
        if (same && shown && shown.path && shown.path !== project.path) return;
        const [projectSnippets, librarySnippets, runs, hookSessions, hook] = await Promise.all([
          api.listSnippets(link, project.token),
          api.listLibrarySnippets(link),
          api.listRuns(link, project.token),
          api.listHookSessions(link, project.token),
          api.getHook(link, project.token),
        ]);
        if (!live()) return;
        store.update((state) => {
          const sortedProject = [...projectSnippets].sort(byUpdatedDesc);
          const sortedLibrary = [...librarySnippets].sort(byUpdatedDesc);
          const candidate = { ...state, projectSnippets: sortedProject, librarySnippets: sortedLibrary };
          const selected = pickSelected(candidate);
          const nextSelectedKey = selected ? snippetKey(selected.scope, selected.id) : null;
          const nextRuns = runs.slice(0, MAX_RUNS);
          const nextSessions = hookSessions.slice(0, MAX_SESSIONS);
          return {
            ...state,
            loaded: true,
            project,
            projectSnippets: sortedProject,
            librarySnippets: sortedLibrary,
            selectedKey: nextSelectedKey,
            runs: nextRuns,
            selectedRunId: nextRuns.some((r) => r.id === state.selectedRunId)
              ? state.selectedRunId
              : nextRuns[0]?.id ?? null,
            hookSessions: nextSessions,
            selectedSessionId: nextSessions.some((s) => s.id === state.selectedSessionId)
              ? state.selectedSessionId
              : nextSessions[0]?.id ?? null,
          };
        });
        applyHookStatus(hook);
        return;
      } catch (err) {
        if (!live() || isSuperseded(err)) return;
        if (err?.code !== "project_changed" || tries >= READ_TRIES) throw err;
      }
    }
  }

  function startBenchRead(options) {
    const p = readBench(options).finally(() => {
      if (pendingBench === p) pendingBench = null;
    });
    pendingBench = p;
    return p;
  }

  async function withProject(what, fn) {
    const run = generation;
    const link = api.bind();
    const live = () => run === generation && link.live();
    if (!live()) throw superseded(what);
    let project = get(store).project;
    if (!project?.token) {
      project = await ensureProject(link);
      if (!live()) throw superseded(what);
      update({ project });
    }
    try {
      const result = await fn(link, project.token);
      if (!live()) throw superseded(what);
      return result;
    } catch (err) {
      if (!live()) throw superseded(what);
      if (err?.code === "project_changed") {
        await readHook({ same: true }).catch(() => {});
      }
      throw err;
    }
  }

  async function withConnection(what, fn) {
    const run = generation;
    const link = api.bind();
    const live = () => run === generation && link.live();
    if (!live()) throw superseded(what);
    const result = await fn(link);
    if (!live()) throw superseded(what);
    return result;
  }

  const view = derived(store, (state) => {
    const selected = pickSelected(state);
    const key = selected ? snippetKey(selected.scope, selected.id) : null;
    const hasDraft = Boolean(key && Object.hasOwn(state.drafts, key));
    const selectedCode = selected ? (hasDraft ? state.drafts[key] : selected.code) : "";
    const selectedDirty = Boolean(selected && hasDraft && state.drafts[key] !== selected.code);
    const selectedRun =
      state.runs.find((r) => r.id === state.selectedRunId) ?? state.runs[0] ?? null;
    const selectedSession =
      state.hookSessions.find((s) => s.id === state.selectedSessionId) ??
      state.hookSessions[0] ??
      null;

    return {
      ...state,
      selected,
      selectedCode,
      selectedDirty,
      selectedRun,
      selectedSession,
    };
  });

  return {
    subscribe: view.subscribe,

    /** Loads initial hook status for the rail dot, plus Bench data if already watched. */
    async load() {
      await readHook();
      if (watchers > 0) await startBenchRead();
    },

    /** Hydrates project token and hook status from GET /project/bootstrap (zero HTTP unless watched). */
    async hydrate({ service, hook } = {}, { resync = false } = {}) {
      if (!service || !hook) return resync ? this.resync() : this.load();
      reads.hook.start();
      const project = { path: service.project ?? "", token: service.project_token ?? "" };
      update({ project });
      applyHookStatus(toHookStatus(hook));
      if (watchers > 0) await startBenchRead(resync ? { same: true } : undefined);
    },

    /** Refreshes server state in place, keeping selection, search, filters, and dirty drafts. */
    async resync() {
      if (watchers > 0) await startBenchRead({ same: true });
      else await readHook({ same: true });
    },

    /** Clears project-scoped state when switching projects or connections. */
    clear() {
      generation++;
      pendingBench = null;
      const current = get(store);
      store.set({
        ...initial(),
        mode: current.mode,
      });
    },

    /** Keeps Bench snippets and history loaded while the Workshop page is open. */
    watch() {
      watchers++;
      if (watchers === 1) {
        startBenchRead().catch((err) => {
          if (!isSuperseded(err)) console.error("Loading Workshop Bench failed:", err);
        });
      }
      let active = true;
      return () => {
        if (active) {
          active = false;
          watchers = Math.max(0, watchers - 1);
        }
      };
    },

    /** Resolves when any in-flight initial Bench load settles (useful for tests). */
    ready: () => pendingBench ?? Promise.resolve(),

    setMode: (mode) => update({ mode: mode === "rigs" ? "rigs" : "bench" }),
    setSearch: (search) => update({ search }),
    setKindFilter: (kindFilter) => update({ kindFilter }),
    selectSnippet: (scope, id) => update({ selectedKey: snippetKey(scope, id), hookError: "" }),
    selectRun: (id) => update({ selectedRunId: id }),
    selectSession: (id) => update({ selectedSessionId: id }),

    setDraft(scope, id, code) {
      const key = snippetKey(scope, id);
      store.update((state) => {
        const snippet = findSnippet(state, key);
        const drafts = { ...state.drafts };
        if (snippet && snippet.code === code) delete drafts[key];
        else drafts[key] = code;
        return { ...state, drafts };
      });
    },

    revertDraft(scope, id) {
      const key = snippetKey(scope, id);
      store.update((state) => {
        if (!Object.hasOwn(state.drafts, key)) return state;
        const drafts = { ...state.drafts };
        delete drafts[key];
        return { ...state, drafts };
      });
    },

    async createSnippet({ scope = "project", name, kind = "script", code = "" }) {
      const created =
        scope === "library"
          ? await withConnection("creating a library snippet", (link) =>
              api.createLibrarySnippet(link, { name, kind, code }),
            )
          : await withProject("creating a project snippet", (link, token) =>
              api.createSnippet(link, token, { name, kind, code }),
            );
      store.update((state) => {
        const field = created.scope === "library" ? "librarySnippets" : "projectSnippets";
        return {
          ...state,
          [field]: upsertById(state[field], created, byUpdatedDesc),
          selectedKey: snippetKey(created.scope, created.id),
          hookError: "",
        };
      });
      return created;
    },

    async updateSnippet(scope, id, patch) {
      const updated =
        scope === "library"
          ? await withConnection("updating a library snippet", (link) =>
              api.updateLibrarySnippet(link, id, patch),
            )
          : await withProject("updating a project snippet", (link, token) =>
              api.updateSnippet(link, token, id, patch),
            );
      const key = snippetKey(updated.scope, updated.id);
      store.update((state) => {
        const field = updated.scope === "library" ? "librarySnippets" : "projectSnippets";
        const drafts = { ...state.drafts };
        if (patch.code !== undefined && drafts[key] === patch.code) delete drafts[key];
        return {
          ...state,
          [field]: upsertById(state[field], updated, byUpdatedDesc),
          drafts,
        };
      });
      return updated;
    },

    async saveSnippet(scope, id) {
      const state = get(store);
      const key = snippetKey(scope, id);
      const snippet = findSnippet(state, key);
      if (!snippet) return null;
      if (!Object.hasOwn(state.drafts, key) || state.drafts[key] === snippet.code) {
        return snippet;
      }
      return this.updateSnippet(scope, id, { code: state.drafts[key] });
    },

    async deleteSnippet(scope, id) {
      if (scope === "library") {
        await withConnection("deleting a library snippet", (link) =>
          api.deleteLibrarySnippet(link, id),
        );
      } else {
        await withProject("deleting a project snippet", (link, token) =>
          api.deleteSnippet(link, token, id),
        );
      }
      const key = snippetKey(scope, id);
      store.update((state) => {
        const field = scope === "library" ? "librarySnippets" : "projectSnippets";
        const nextList = state[field].filter((s) => s.id !== id);
        const drafts = { ...state.drafts };
        delete drafts[key];
        const nextState = { ...state, [field]: nextList, drafts };
        if (state.selectedKey === key) {
          const fallback = pickSelected({ ...nextState, selectedKey: null });
          nextState.selectedKey = fallback ? snippetKey(fallback.scope, fallback.id) : null;
        }
        return nextState;
      });
    },

    async copySnippet(fromScope, id, toScope) {
      const state = get(store);
      const key = snippetKey(fromScope, id);
      const source = findSnippet(state, key);
      if (!source) return null;
      const code = Object.hasOwn(state.drafts, key) ? state.drafts[key] : source.code;
      return this.createSnippet({
        scope: toScope,
        name: source.name,
        kind: source.kind,
        code,
      });
    },

    async runScript({ snippet, code, timeoutMs } = {}) {
      const current = get(view);
      const target = snippet ?? current.selected;
      const runCode = code ?? (target ? (current.drafts[snippetKey(target.scope, target.id)] ?? target.code) : "");
      const runId = newId();
      const startedAt = new Date().toISOString();
      update({
        activeRun: {
          id: runId,
          snippetId: target?.id ?? null,
          snippetName: target?.name ?? "Ad-hoc script",
          scope: target?.scope ?? "project",
          startedAt,
        },
        stoppingRun: false,
      });
      try {
        const completed = await withProject("running a Bench script", (link, token) =>
          api.runScript(link, token, {
            id: runId,
            code: runCode,
            snippetId: target?.id ?? undefined,
            scope: target?.scope ?? "project",
            snippetName: target?.name ?? undefined,
            timeoutMs,
          }),
        );
        store.update((state) => ({
          ...state,
          activeRun: state.activeRun?.id === runId ? null : state.activeRun,
          stoppingRun: false,
          runs: upsertRun(state.runs, completed),
          selectedRunId: completed.id,
        }));
        return completed;
      } catch (err) {
        store.update((state) => ({
          ...state,
          activeRun: state.activeRun?.id === runId ? null : state.activeRun,
          stoppingRun: false,
        }));
        throw err;
      }
    },

    async stopRun() {
      const active = get(store).activeRun;
      if (!active?.id) return;
      update({ stoppingRun: true });
      try {
        await withProject("stopping a Bench script", (link, token) =>
          api.stopRun(link, token, active.id),
        );
      } finally {
        update({ stoppingRun: false });
      }
    },

    async clearRuns() {
      await withProject("clearing Bench run history", (link, token) =>
        api.clearRuns(link, token),
      );
      update({ runs: [], selectedRunId: null });
    },

    loadRunSnapshot(runId) {
      const state = get(store);
      const run = state.runs.find((r) => r.id === runId);
      if (!run) return false;
      const selected = pickSelected(state);
      if (!selected) return false;
      this.setDraft(selected.scope, selected.id, run.codeSnapshot);
      return true;
    },

    async attachHook({ snippet, code } = {}) {
      const current = get(view);
      const target = snippet ?? current.selected;
      const hookCode =
        code ?? (target ? (current.drafts[snippetKey(target.scope, target.id)] ?? target.code) : "");
      update({ hookBusy: true, hookError: "" });
      try {
        const status = await withProject("attaching a Bench hook", (link, token) =>
          api.attachHook(link, token, {
            snippetId: target?.id ?? undefined,
            scope: target?.scope ?? "project",
            code: hookCode,
            snippetName: target?.name ?? undefined,
          }),
        );
        applyHookStatus(status);
        return status;
      } catch (err) {
        if (!isSuperseded(err)) {
          update({ hookError: serviceErrorMessage(err, "Could not attach hook") });
        }
        throw err;
      } finally {
        update({ hookBusy: false });
      }
    },

    async trustAndAttachPending() {
      const { hook } = get(store);
      if (hook.status !== "untrusted_pending" || !hook.snippetId) return null;
      update({ hookBusy: true, hookError: "" });
      try {
        const status = await withProject("trusting and attaching pending Bench hook", (link, token) =>
          api.attachHook(link, token, {
            snippetId: hook.snippetId,
            scope: hook.scope || "project",
          }),
        );
        applyHookStatus(status);
        return status;
      } catch (err) {
        if (!isSuperseded(err)) {
          update({ hookError: serviceErrorMessage(err, "Could not attach hook") });
        }
        throw err;
      } finally {
        update({ hookBusy: false });
      }
    },

    async detachHook() {
      update({ hookBusy: true, hookError: "" });
      try {
        const status = await withProject("detaching the Bench hook", (link, token) =>
          api.detachHook(link, token),
        );
        applyHookStatus(status);
        return status;
      } finally {
        update({ hookBusy: false });
      }
    },

    async clearHookSessions() {
      await withProject("clearing Bench hook history", (link, token) =>
        api.clearHookSessions(link, token),
      );
      update({ hookSessions: [], selectedSessionId: null });
    },

    async promoteSnippet(snippet, { existingPackageIds = [] } = {}) {
      const current = get(view);
      const target = snippet ?? current.selected;
      if (!target) throw new Error("No snippet selected to promote");
      const key = snippetKey(target.scope, target.id);
      const code = Object.hasOwn(current.drafts, key) ? current.drafts[key] : target.code;
      const payload = buildPromoteRigPayload(
        { name: target.name, kind: target.kind, code },
        { existingPackageIds },
      );
      const rig = await withProject("promoting snippet to rig", (link, token) =>
        api.installRig(link, token, payload.files, { approve: true }),
      );
      return { rig, packageId: payload.packageId, mainFile: payload.mainFile };
    },

    // SSE event handlers
    onSnippetUpsert(event) {
      if (!event?.snippet?.id) return;
      const scope = event.scope === "library" ? "library" : "project";
      const snippet = toSnippet(event.snippet, scope);
      store.update((state) => {
        const field = scope === "library" ? "librarySnippets" : "projectSnippets";
        const nextList = upsertById(state[field], snippet, byUpdatedDesc);
        const nextState = { ...state, [field]: nextList };
        if (!state.selectedKey) {
          nextState.selectedKey = snippetKey(scope, snippet.id);
        }
        return nextState;
      });
    },

    onSnippetDeleted(event) {
      if (!event?.id) return;
      const scope = event.scope === "library" ? "library" : "project";
      const key = snippetKey(scope, event.id);
      store.update((state) => {
        const field = scope === "library" ? "librarySnippets" : "projectSnippets";
        const nextList = state[field].filter((s) => s.id !== event.id);
        const drafts = { ...state.drafts };
        delete drafts[key];
        const nextState = { ...state, [field]: nextList, drafts };
        if (state.selectedKey === key) {
          const fallback = pickSelected({ ...nextState, selectedKey: null });
          nextState.selectedKey = fallback ? snippetKey(fallback.scope, fallback.id) : null;
        }
        return nextState;
      });
    },

    onRunCompleted(event) {
      if (!event?.run?.id) return;
      const run = toRun(event.run);
      store.update((state) => ({
        ...state,
        runs: upsertRun(state.runs, run),
        selectedRunId: state.selectedRunId ?? run.id,
      }));
    },

    onHookStatus(event) {
      applyHookStatus(toHookStatus(event));
    },

    onHookLog(event) {
      if (!event) return;
      const entry = toLogEntry(event);
      store.update((state) => {
        const liveFeed = [...state.liveFeed, entry].slice(-MAX_LIVE_FEED);
        let hook = state.hook;
        let hookSessions = state.hookSessions;
        if (hook.session && event.session_id && hook.session.id === event.session_id) {
          const updatedSession = {
            ...hook.session,
            errors: hook.session.errors + (entry.level === "error" ? 1 : 0),
            logs: [...(hook.session.logs ?? []), entry].slice(-MAX_LIVE_FEED),
          };
          hook = { ...hook, session: updatedSession };
          hookSessions = upsertSession(hookSessions, updatedSession);
        }
        return { ...state, liveFeed, hook, hookSessions };
      });
    },

    onStreamOpen() {
      if (watchers > 0) {
        readHook({ same: true }).catch(() => {});
      }
    },
  };
}
