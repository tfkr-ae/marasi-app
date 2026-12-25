// State for noisy-header hiding across read-only and editable HTTP editors.
// The app-wide toggle and default rule list persist in marasi_appconfig.yaml;
// an optional per-project override persists in the service's client setting
// `editor.hidden_headers` (docs/adr/2026-10-16-app-defaults-with-project-overrides.md).
//
// Performance: `hiddenHeadersState` memoizes the compiled matcher by list
// content so unrelated refreshes/resyncs preserve the exact matcher reference
// and trigger zero CodeMirror reconfigurations.
import { derived, get, writable } from "svelte/store";
import { boundAction } from "../lib/service/boundAction.js";
import { isSuperseded } from "../lib/service/errors.js";
import {
  SEEDED_HIDDEN_HEADERS,
  compileHeaderMatcher,
  isValidHeaderRule,
  normalizeHeaderRule,
  normalizeHeaderRules,
} from "../lib/hiddenHeadersRules.js";

/** The project client-setting key holding the project's own hidden headers list. */
export const HIDDEN_HEADERS_KEY = "editor.hidden_headers";

function sameList(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function readAppShape(raw) {
  const enabled = typeof raw?.Enabled === "boolean" ? raw.Enabled : true;
  const headers = Array.isArray(raw?.Headers) ? normalizeHeaderRules(raw.Headers) : [...SEEDED_HIDDEN_HEADERS];
  return { enabled, headers };
}

export function createHiddenHeadersStore(api) {
  const enabled = writable(true);
  const appHeaders = writable([...SEEDED_HIDDEN_HEADERS]);
  /** null while following the app default; string[] when the project has its own list. */
  const projectHeaders = writable(null);
  const projectLoaded = writable(false);

  // Memoized derived stores: only recompile the matcher when the effective
  // list's contents actually change, avoiding needless editor reconfigures.
  let cachedList = [...SEEDED_HIDDEN_HEADERS];
  let cachedMatcher = compileHeaderMatcher(cachedList);
  let cachedEnabled = true;
  let cachedState = Object.freeze({ enabled: cachedEnabled, headers: cachedList, matcher: cachedMatcher });

  const effectiveHeaders = derived([appHeaders, projectHeaders], ([$app, $project]) => {
    const next = $project ?? $app;
    if (!sameList(next, cachedList)) {
      cachedList = [...next];
      cachedMatcher = compileHeaderMatcher(cachedList);
    }
    return cachedList;
  });

  const editorState = derived([enabled, effectiveHeaders], ([$enabled, $headers]) => {
    if ($enabled !== cachedEnabled || $headers !== cachedState.headers || cachedMatcher !== cachedState.matcher) {
      cachedEnabled = $enabled;
      cachedState = Object.freeze({ enabled: $enabled, headers: $headers, matcher: cachedMatcher });
    }
    return cachedState;
  });

  const hasProjectOverride = derived(projectHeaders, ($project) => $project !== null);

  let generation = 0;
  let projectReadFailed = false;

  async function readApp() {
    try {
      const cfg = readAppShape(await api.getAppConfig());
      enabled.set(cfg.enabled);
      if (!sameList(get(appHeaders), cfg.headers)) appHeaders.set(cfg.headers);
    } catch (error) {
      console.error("reading hidden headers config, using defaults:", error);
    }
  }

  async function setEnabled(next) {
    const value = Boolean(next);
    const before = get(enabled);
    if (value === before) return value;
    enabled.set(value);
    try {
      const saved = readAppShape(await api.setEnabled(value));
      enabled.set(saved.enabled);
      if (!sameList(get(appHeaders), saved.headers)) appHeaders.set(saved.headers);
      return saved.enabled;
    } catch (error) {
      enabled.set(before);
      throw error;
    }
  }

  async function toggleEnabled() {
    return setEnabled(!get(enabled));
  }

  async function saveDefault(headers) {
    const next = normalizeHeaderRules(headers);
    const before = get(appHeaders);
    appHeaders.set(next);
    try {
      const saved = readAppShape(await api.saveDefaultHeaders(next));
      enabled.set(saved.enabled);
      appHeaders.set(saved.headers);
      return saved.headers;
    } catch (error) {
      appHeaders.set(before);
      throw error;
    }
  }

  async function resetDefault() {
    const before = get(appHeaders);
    appHeaders.set([...SEEDED_HIDDEN_HEADERS]);
    try {
      const saved = readAppShape(await api.resetDefaultHeaders());
      enabled.set(saved.enabled);
      appHeaders.set(saved.headers);
      return saved.headers;
    } catch (error) {
      appHeaders.set(before);
      throw error;
    }
  }

  async function saveProject(headers) {
    const next = normalizeHeaderRules(headers);
    const before = get(projectHeaders);
    const at = generation;
    const action = boundAction(api.bind?.());
    projectHeaders.set(next);
    try {
      await action.step(() => api.setClientSetting(HIDDEN_HEADERS_KEY, next));
      return next;
    } catch (error) {
      if (at === generation) projectHeaders.set(before);
      throw error;
    }
  }

  async function resetProject() {
    const before = get(projectHeaders);
    const at = generation;
    const action = boundAction(api.bind?.());
    projectHeaders.set(null);
    try {
      await action.step(() => api.deleteClientSetting(HIDDEN_HEADERS_KEY));
    } catch (error) {
      if (at === generation) projectHeaders.set(before);
      throw error;
    }
  }

  /**
   * Adds one header name to the project's override (or the app default when
   * `allProjects` is true or no project is loaded). Ensures hiding is enabled
   * so the researcher sees the header fold immediately. Returns `{ rule, added,
   * scope, undo }`.
   */
  async function hideHeader(rawName, { allProjects = false } = {}) {
    const rule = normalizeHeaderRule(rawName);
    if (!isValidHeaderRule(rule)) {
      throw new Error(`Invalid header name: ${rawName}`);
    }
    if (!allProjects && projectReadFailed) {
      throw new Error("Could not read this project's hidden headers");
    }
    const useProject = !allProjects && get(projectLoaded);
    const wasEnabled = get(enabled);

    if (useProject) {
      const at = generation;
      const link = api.bind?.();
      const stillHere = () => at === generation && (link?.live() ?? true);
      const beforeProject = get(projectHeaders);
      const current = beforeProject ?? get(appHeaders);
      const already = current.includes(rule);
      if (!already) await saveProject([...current, rule]);
      if (!stillHere()) {
        return { rule, added: !already, scope: "project", async undo() {} };
      }
      if (!wasEnabled) await setEnabled(true);
      return {
        rule,
        added: !already,
        scope: "project",
        async undo() {
          if (!stillHere()) return;
          try {
            if (!already) {
              if (beforeProject === null) await resetProject();
              else await saveProject(beforeProject);
            }
            if (!wasEnabled && stillHere()) await setEnabled(false);
          } catch (error) {
            if (isSuperseded(error)) return;
            throw error;
          }
        },
      };
    }

    const beforeApp = get(appHeaders);
    const already = beforeApp.includes(rule);
    if (!already) await saveDefault([...beforeApp, rule]);
    if (!wasEnabled) await setEnabled(true);
    return {
      rule,
      added: !already,
      scope: "app",
      async undo() {
        if (!already) await saveDefault(beforeApp);
        if (!wasEnabled) await setEnabled(false);
      },
    };
  }

  async function loadProject() {
    const loading = ++generation;
    try {
      const setting = await api.getClientSetting(HIDDEN_HEADERS_KEY);
      if (loading !== generation) return;
      projectReadFailed = false;
      projectLoaded.set(true);
      if (setting && Array.isArray(setting.value)) {
        const next = normalizeHeaderRules(setting.value);
        if (!sameList(get(projectHeaders), next)) projectHeaders.set(next);
      } else {
        projectHeaders.set(null);
      }
    } catch (error) {
      if (loading !== generation) return;
      console.error("Reading the project's hidden headers failed:", error);
      // Keep the previously loaded project list on a failed resync, and avoid
      // treating an unread project as "no own list" so hiding a header never
      // overwrites the project's stored list with the app default.
      if (!get(projectLoaded)) projectReadFailed = true;
    }
  }

  function clear() {
    generation++;
    projectReadFailed = false;
    projectLoaded.set(false);
    projectHeaders.set(null);
  }

  return {
    enabled,
    appHeaders,
    projectHeaders,
    projectLoaded,
    hasProjectOverride,
    effectiveHeaders,
    editorState,
    readApp,
    setEnabled,
    toggleEnabled,
    saveDefault,
    resetDefault,
    saveProject,
    resetProject,
    hideHeader,
    loadProject,
    resync: loadProject,
    clear,
  };
}
