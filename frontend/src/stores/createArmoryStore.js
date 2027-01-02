// The Armory's store. armoryStore.js binds it to the service through
// armoryApi.js, whose keys keep the old binding names; tests load it with
// a fake service client or a fake API.
import { get, writable } from "svelte/store";
import { clampDrawerSplit } from "./createLedgerStore.js";
import { planDeletion } from "./armoryDeletion.js";
import { createRunTrafficView } from "./createArmoryRunTraffic.js";
import { boundAction } from "../lib/service/boundAction.js";
import { defaultRunSettings, normalizeRunSettings } from "../lib/armory/wordlistAssignment.js";
import { isActiveRun, isPausedRun, toFailedAttempt, toRun, toTemplate, toWordlists } from "./armoryApi.js";

/** How long cancelling the active runs waits for them to stop. */
export const CANCEL_TIMEOUT_MS = 5000;
const CANCEL_POLL_MS = 100;

function initialState(projectStateVersion = 0) {
  return {
    projectStateVersion,
    templates: [],
    runsByTemplate: {},
    wordlists: [],
    // The active runs, in progress or paused: run id → { TemplateID, Paused }.
    activeRuns: {},
    search: "",
    selectedTemplateId: null,
    templateDraft: null,
    runSettingsByTemplate: {},
    selectedRunByTemplate: {},
  };
}

// The drawer's share of the workspace height: the dragged `split` (the
// workspace layout's armory_drawer, which outlasts a restart), or else the
// open traffic section's, so opening a pair covers the table and nothing
// above it moves; 38 % while the traffic section is folded or unmeasured.
export function drawerShareOf(split, { trafficOpen, trafficHeight, workspaceHeight }) {
  if (split != null) return split;
  if (!trafficOpen || !trafficHeight || !workspaceHeight) return 0.38;
  return clampDrawerSplit(trafficHeight / workspaceHeight);
}

function sortTemplates(templates) {
  return [...templates].sort((left, right) => {
    if (left.ID === right.ID) return 0;
    return left.ID < right.ID ? -1 : 1;
  });
}

// An active run's entry in the active set.
const activeEntry = (run) => ({ TemplateID: run.TemplateID, Paused: isPausedRun(run) });

// The active set from GET /armory/run?status=in_progress,paused.
const activeRunsMap = (runs) => Object.fromEntries(runs.map((run) => [run.ID, activeEntry(run)]));

/** The ids of the active runs, in progress or paused. */
export const activeRunIdsOf = (state) => Object.keys(state.activeRuns);

/**
 * How many runs are active (in progress or paused), in all and per template,
 * and how many of those are paused (the rail, Home and the template list).
 */
export function activeCountsOf(state) {
  const byTemplate = {};
  const pausedByTemplate = {};
  let paused = 0;
  for (const { TemplateID, Paused } of Object.values(state.activeRuns)) {
    byTemplate[TemplateID] = (byTemplate[TemplateID] ?? 0) + 1;
    if (Paused) {
      paused += 1;
      pausedByTemplate[TemplateID] = (pausedByTemplate[TemplateID] ?? 0) + 1;
    }
  }
  return { total: Object.keys(state.activeRuns).length, paused, byTemplate, pausedByTemplate };
}

/** Refusals that mean the run moved on before the command reached it. */
const STALE_RUN_CODES = new Set(["run_not_in_progress", "run_not_paused", "run_not_active"]);

export function createArmoryStore(api) {
  const {
    CancelArmoryRun,
    PauseArmoryRun,
    ResumeArmoryRun,
    CreateArmoryRun,
    CreateArmoryTemplate,
    CreateArmoryTemplateFromRequest,
    DeleteArmoryRun,
    DeleteArmoryTemplate,
    GetActiveArmoryRuns,
    GetArmoryRun,
    GetArmoryRunScope,
    GetArmoryFailedAttempts,
    GetArmoryRuns,
    GetArmoryTemplates,
    GetArmoryWordlists,
    QueryArmoryRunTraffic,
    CountArmoryRunTraffic,
    PreviewArmoryWordlist,
    StartArmoryRun,
    UpdateArmoryTemplate,
    ValidateArmoryRun,
  } = api;
  let projectStateVersion = 0;

  async function createRun({ templateId, attackType, useHTTPS = false, wordlists = [], maxConcurrent = 1 }) {
    const run = await CreateArmoryRun(templateId, attackType, useHTTPS, wordlists, maxConcurrent);
    upsertRun(run);
    return run;
  }

  // Resolves to the run's scope (toRunScope).
  const validateRun = ({ rawTemplate, framing = "", attackType, useHTTPS = false, wordlists = [], maxConcurrent = 1 }, options) =>
    ValidateArmoryRun(rawTemplate, attackType, useHTTPS, wordlists, maxConcurrent, { ...options, framing });

  async function startRun(id) {
    await StartArmoryRun(id);
    return refreshRun(id);
  }
  const { subscribe, set, update } = writable(initialState());
  // The selected run's traffic: its sorted rows, read a page at a time, and
  // the pair open in the drawer (createArmoryRunTraffic.js). armoryStore.js
  // flushes its buffered events.
  const runTraffic = createRunTrafficView({
    queryRunTraffic: (runId, req) => QueryArmoryRunTraffic(runId, req),
    countRunTraffic: (runId, field, asOf, filter) => CountArmoryRunTraffic(runId, field, asOf, filter),
    failedAttempts: (runId) => GetArmoryFailedAttempts(runId),
  });

  // Adds or replaces a run in its template's runs, when those are loaded
  // or `always`, and keeps the active runs in step with its status.
  function upsertRun(run, { always = true } = {}) {
    update((state) => {
      const loaded = state.runsByTemplate[run.TemplateID];
      const runs = loaded || [];
      const exists = runs.some((item) => item.ID === run.ID);
      const { [run.ID]: _, ...activeRuns } = state.activeRuns;
      if (isActiveRun(run)) activeRuns[run.ID] = activeEntry(run);

      return {
        ...state,
        activeRuns,
        runsByTemplate: !loaded && !always
          ? state.runsByTemplate
          : {
              ...state.runsByTemplate,
              [run.TemplateID]: exists
                ? runs.map((item) => (item.ID === run.ID ? run : item))
                : [...runs, run],
            },
      };
    });
  }

  // Forgets a run, and its selection.
  function removeRun(id) {
    update((state) => {
      const selectedRunByTemplate = Object.fromEntries(
        Object.entries(state.selectedRunByTemplate).map(
          ([templateId, runId]) => [templateId, runId === id ? null : runId],
        ),
      );
      const runsByTemplate = Object.fromEntries(
        Object.entries(state.runsByTemplate).map(([templateId, runs]) => [
          templateId,
          runs.filter((run) => run.ID !== id),
        ]),
      );
      return {
        ...state,
        runsByTemplate,
        selectedRunByTemplate,
        activeRuns: Object.fromEntries(Object.entries(state.activeRuns).filter(([runId]) => runId !== id)),
      };
    });
  }

  // Forgets a template, its runs and what the page kept for it.
  function removeTemplate(id) {
    update((state) => {
      const runsByTemplate = { ...state.runsByTemplate };
      const runSettingsByTemplate = { ...state.runSettingsByTemplate };
      const selectedRunByTemplate = { ...state.selectedRunByTemplate };
      delete runsByTemplate[id];
      delete runSettingsByTemplate[id];
      delete selectedRunByTemplate[id];
      return {
        ...state,
        templates: state.templates.filter((template) => template.ID !== id),
        runsByTemplate,
        runSettingsByTemplate,
        selectedRunByTemplate,
        selectedTemplateId:
          state.selectedTemplateId === id ? null : state.selectedTemplateId,
        templateDraft:
          state.templateDraft?.templateId === id ? null : state.templateDraft,
      };
    });
  }

  function upsertTemplate(template) {
    update((state) => {
      const exists = state.templates.some((item) => item.ID === template.ID);
      return {
        ...state,
        templates: sortTemplates(
          exists
            ? state.templates.map((item) =>
                item.ID === template.ID ? template : item,
              )
            : [...state.templates, template],
        ),
      };
    });
  }

  // Reads the templates, wordlists and active runs together.
  async function populate() {
    const version = projectStateVersion;
    const [templates, wordlists, activeRuns] = await Promise.all([
      GetArmoryTemplates(),
      GetArmoryWordlists(),
      GetActiveArmoryRuns(),
    ]);
    if (version !== projectStateVersion) return;
    set({
      ...initialState(version),
      templates: sortTemplates(templates),
      wordlists,
      activeRuns: activeRunsMap(activeRuns),
    });
  }

  // Hydrates only active runs from GET /project/bootstrap (zero HTTP); templates
  // and wordlists load lazily when the Armory page or wordlist picker opens.
  function hydrateActiveRuns(list) {
    if (!list) return populate();
    const activeRuns = activeRunsMap((list.items ?? []).map(toRun));
    update((state) => ({ ...state, activeRuns }));
  }

  // Loads templates and wordlists on demand without clobbering live activeRuns.
  async function loadDeferred() {
    const version = projectStateVersion;
    const [templates, wordlists] = await Promise.all([GetArmoryTemplates(), GetArmoryWordlists()]);
    if (version !== projectStateVersion) return;
    update((state) => ({
      ...state,
      templates: sortTemplates(templates),
      wordlists,
    }));
  }

  async function loadRuns(templateId) {
    const version = projectStateVersion;
    const runs = await GetArmoryRuns(templateId);
    if (version !== projectStateVersion) return [];
    update((state) => ({
      ...state,
      runsByTemplate: {
        ...state.runsByTemplate,
        [templateId]: runs,
      },
    }));
    return runs;
  }

  async function refreshRun(id) {
    const version = projectStateVersion;
    const run = await GetArmoryRun(id);
    if (version !== projectStateVersion) return run;
    upsertRun(run);
    return run;
  }

  // Reads the service's data again in place after a stream reset: the
  // templates, wordlists, active runs, the runs already loaded and the open
  // run's traffic. What only the app holds stays: the selection, the
  // template draft, run settings, search and the drawer.
  async function resync() {
    const version = projectStateVersion;
    const loadedTemplateIds = Object.keys(get({ subscribe }).runsByTemplate);
    const [templates, wordlists, activeRuns, runs] = await Promise.all([
      GetArmoryTemplates(),
      GetArmoryWordlists(),
      GetActiveArmoryRuns(),
      Promise.all(loadedTemplateIds.map((id) => GetArmoryRuns(id).catch(() => null))),
    ]);
    if (version !== projectStateVersion) return;
    const known = new Set(templates.map((template) => template.ID));
    update((state) => {
      const runsByTemplate = {};
      loadedTemplateIds.forEach((id, i) => {
        if (known.has(id)) runsByTemplate[id] = runs[i] || state.runsByTemplate[id] || [];
      });
      return {
        ...state,
        templates: sortTemplates(templates),
        wordlists,
        activeRuns: activeRunsMap(activeRuns),
        runsByTemplate,
      };
    });
    for (const id of Object.keys(get({ subscribe }).runSettingsByTemplate)) {
      if (!known.has(id)) removeTemplate(id);
    }
    const state = get({ subscribe });
    if (state.selectedTemplateId && !known.has(state.selectedTemplateId)) removeTemplate(state.selectedTemplateId);
    await Promise.all([runTraffic.showNew(), runTraffic.readFailedAttempts()]);
  }

  // Runs a command that answers the run as it is afterwards, and keeps it.
  // A refusal because the run moved on (another client paused or finished
  // it) reads the run again before it rejects, so the page catches up.
  // Pause and resume act on an active run, so a reply that still calls it
  // active once an armory.run.* event has taken it out of the active set
  // (it finished, or was deleted, while the command was answering) is stale
  // and is not kept.
  async function runCommand(command, id) {
    const version = projectStateVersion;
    try {
      const run = await command(id);
      const stale = isActiveRun(run) && !(run.ID in get({ subscribe }).activeRuns);
      if (version === projectStateVersion && !stale) upsertRun(run, { always: false });
      return run;
    } catch (err) {
      if (STALE_RUN_CODES.has(err?.code)) await refreshRun(id).catch(() => {});
      throw err;
    }
  }

  // Cancels every active run, read afresh from the service, and waits until
  // none is running, or rejects after timeoutMs. A run that stopped on its
  // own before its cancel is fine.
  async function cancelActiveRuns({
    timeoutMs = CANCEL_TIMEOUT_MS,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
  } = {}) {
    let running = (await refreshActiveRuns()) ?? [];
    await Promise.all(
      running.map((id) =>
        CancelArmoryRun(id).catch((err) => {
          if (err?.code !== "run_not_active") throw err;
        }),
      ),
    );
    const deadline = now() + timeoutMs;
    while (running.length > 0) {
      const runs = await Promise.all(running.map((id) => refreshRun(id)));
      running = runs.filter(isActiveRun).map((run) => run.ID);
      if (running.length === 0) break;
      if (now() >= deadline) throw new Error("timed out cancelling active Armory runs");
      await sleep(CANCEL_POLL_MS);
    }
  }

  async function refreshActiveRuns() {
    const version = projectStateVersion;
    const activeRuns = activeRunsMap(await GetActiveArmoryRuns());
    if (version !== projectStateVersion) return null;
    update((state) => ({ ...state, activeRuns }));
    return Object.keys(activeRuns);
  }

  // An action that also ends once another project's data is loaded.
  function projectAction() {
    const link = api.bind?.();
    const version = projectStateVersion;
    return boundAction({ live: () => version === projectStateVersion && (link?.live() ?? true) });
  }

  // What planDelete needs to know about each kind of record.
  const deletions = {
    run: {
      activeCode: "run_active",
      readRuns: async (id) => [await refreshRun(id)],
      remove: (id) => DeleteArmoryRun(id),
      forget: removeRun,
      held: (state, id) => Object.values(state.runsByTemplate).some((runs) => runs.some((run) => run.ID === id)),
    },
    template: {
      activeCode: "template_has_active_run",
      readRuns: loadRuns,
      remove: (id) => DeleteArmoryTemplate(id),
      forget: removeTemplate,
      held: (state, id) => state.templates.some((template) => template.ID === id),
    },
  };

  /**
   * Plans the delete of a `kind` ("run" or "template") with every request it
   * sent, for its confirmation: planDeletion's { counts, confirm }
   * (armoryDeletion.js), or null when it was deleted while it was counted.
   */
  async function planDelete(kind, id, { countRequests, deleteRequests }) {
    const { activeCode, readRuns, remove, forget, held } = deletions[kind];
    const plan = await planDeletion({
      action: projectAction(),
      activeCode,
      readRuns: () => readRuns(id),
      newestPair: async (runId) => (await QueryArmoryRunTraffic(runId, { Limit: 1 })).AsOf,
      remove: () => remove(id),
      forget: () => forget(id),
      countRequests,
      deleteRequests,
      onRequestsDeleted: (runIds) => Promise.all(runIds.map((runId) => runTraffic.onPairsDeleted(runId).catch(() => {}))),
    });
    return held(get({ subscribe }), id) ? plan : null;
  }

  return {
    subscribe,
    runTraffic,

    clear: () => {
      runTraffic.clear();
      set(initialState(++projectStateVersion));
    },
    populate,
    hydrateActiveRuns,
    loadDeferred,
    resync,

    setSearch: (search) => update((state) => ({ ...state, search })),

    selectTemplate: (template) => {
      let selection;
      update((state) => {
        const templateId = template.ID;
        const sameTemplate = state.selectedTemplateId === templateId;
        const settings = state.runSettingsByTemplate[templateId]
          ? normalizeRunSettings(state.runSettingsByTemplate[templateId])
          : defaultRunSettings();
        const templateDraft =
          sameTemplate && state.templateDraft?.templateId === templateId
            ? state.templateDraft
            : {
                templateId,
                name: template.Name,
                description: template.Description || "",
                rawTemplate: template.RawTemplate,
              };
        selection = {
          templateDraft,
          settings,
          selectedRunId: state.selectedRunByTemplate[templateId] ?? null,
        };

        return {
          ...state,
          selectedTemplateId: templateId,
          templateDraft,
          runSettingsByTemplate: {
            ...state.runSettingsByTemplate,
            [templateId]: settings,
          },
        };
      });
      return selection;
    },

    updateTemplateDraft: (templateId, templateDraft) =>
      update((state) => {
        if (state.selectedTemplateId !== templateId) return state;
        return {
          ...state,
          templateDraft: { templateId, ...templateDraft },
        };
      }),

    updateRunSettings: (templateId, settings) =>
      update((state) => ({
        ...state,
        runSettingsByTemplate: {
          ...state.runSettingsByTemplate,
          [templateId]: normalizeRunSettings(settings),
        },
      })),

    selectRun: (templateId, runId) =>
      update((state) => ({
        ...state,
        selectedRunByTemplate: {
          ...state.selectedRunByTemplate,
          [templateId]: runId,
        },
      })),

    createTemplate: async ({ name, description = "", rawTemplate }) => {
      const template = await CreateArmoryTemplate(
        name,
        description,
        rawTemplate,
      );
      upsertTemplate(template);
      return template;
    },

    createTemplateFromRequest: async (requestId) => {
      const template = await CreateArmoryTemplateFromRequest(requestId);
      upsertTemplate(template);
      return template;
    },

    updateTemplate: async (id, { name, description = "", rawTemplate }) => {
      const updated = await UpdateArmoryTemplate(id, name, description, rawTemplate);
      update((state) => ({
        ...state,
        templates: state.templates.map((template) => (template.ID === id ? updated : template)),
      }));
    },

    planDelete,

    loadRuns,

    // The service's armory.* and wordlist.* events, in the API's shapes.
    onTemplate: (template) => upsertTemplate(toTemplate(template)),
    onTemplateDeleted: ({ id }) => removeTemplate(id),
    onRun: (run) => upsertRun(toRun(run), { always: false }),
    onFailedAttempt: (attempt) => runTraffic.onFailedAttempt(attempt.run_id, toFailedAttempt(attempt)),
    onRunDeleted: ({ id }) => removeRun(id),
    onWordlists: (list) => update((state) => ({ ...state, wordlists: toWordlists(list) })),

    validateRun,

    /**
     * Starts a draft run once `confirmScope(scope)` (toRunScope) resolves
     * true: one action on the connection it began on. Resolves to the run, or
     * null when `confirmScope` stopped it.
     */
    startRun: async (id, { confirmScope = async () => true } = {}) => {
      const action = boundAction(api.bind?.());
      const scope = await action.step(() => GetArmoryRunScope(id));
      if (!(await action.step(() => confirmScope(scope)))) return null;
      return action.step(() => startRun(id));
    },

    /**
     * With `start`, asks `confirmScope(scope)` first. Then saves the template
     * (`save()`, resolving false to stop), creates the run, tells
     * `created(run)`, and with `start` starts it: one action on the
     * connection it began on (boundAction.js), so a switch on the way stops
     * it with a superseded error. Resolves to the run, or null when
     * `confirmScope` or `save` stopped it, with nothing created.
     */
    launchRun: async (run, { save = async () => true, start = false, created = () => {}, confirmScope = async () => true } = {}) => {
      const action = boundAction(api.bind?.());
      if (start) {
        const scope = await action.step(() => validateRun(run));
        if (!(await action.step(() => confirmScope(scope)))) return null;
      }
      if (!(await action.step(save))) return null;
      const made = await action.step(() => createRun(run));
      created(made);
      if (start) await action.step(() => startRun(made.ID));
      return made;
    },

    cancelRun: async (id) => {
      await CancelArmoryRun(id);
    },

    /** Pauses a run in progress; it reads paused at once. */
    pauseRun: (id) => runCommand(PauseArmoryRun, id),
    /** Resumes a paused run, which sends its kept queue. */
    resumeRun: (id) => runCommand(ResumeArmoryRun, id),

    cancelActiveRuns,

    loadWordlists: async () => {
      const wordlists = await GetArmoryWordlists();
      update((state) => ({ ...state, wordlists }));
      return wordlists;
    },

    previewWordlist: (name, limit = 20) => PreviewArmoryWordlist(name, limit),
  };
}
