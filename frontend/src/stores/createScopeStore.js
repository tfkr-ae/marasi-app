// Compass's data: the open project's scope rules, its default policy and
// the scope switch, read from the service and replaced from each
// scope.updated, and what Compass shows of them: the rules under Exclude,
// Include and Global, each as a readable pattern with its owner, filtered
// by the toolbar's Filter rules… field, and the Test strip's verdict for a
// URL with the rule that decided it. Backend calls go through the
// injected `api` (createScopeApi's shape), so tests run against a fake:
//
//   scope() -> {enabled, defaultPolicy, rules}
//   check(url) -> {inScope, testedUrl, scopeEnabled, rule}
//
// `extensionNames` is a store of the extensions' names by id (a Map), for the
// extension that owns a rule.
import { derived, get, readable, writable } from "svelte/store";
import { byPattern, includesIdle, readableRule, ruleFields, withScheme } from "../lib/compass/scopeRules.js";
import { serviceErrorMessage } from "../lib/service/errors.js";
import { patternErrors, toScope } from "./scopeApi.js";

const SECTIONS = [
  { key: "exclude", title: "Exclude", holds: (r) => r.owner !== "global" && r.action === "exclude" },
  { key: "include", title: "Include", holds: (r) => r.owner !== "global" && r.action === "include" },
  { key: "global", title: "Global", holds: (r) => r.owner === "global" },
];

/** Who a rule came from, as the Owner column reads it. */
function ownerLabel(rule, extensionNames) {
  if (rule.owner === "project") return "Project";
  if (rule.owner === "rig") return extensionNames.get(rule.ownerId) ?? "Rig";
  if (rule.orphaned) return "Orphaned";
  return rule.builtin ? "Built-in" : "Global";
}

/**
 * What a rule's owner lets the rule modal do, decided here and nowhere else:
 * `edit`, `remove`, `locked` (why it can't be edited, or "") and `note`
 * (shown under the fields). Every owner lets the project toggle a rule.
 *
 *   project       → edit, delete
 *   global (copy) → edit, which changes this machine's global; deleting a
 *                   global is Settings › Scope's, never Compass's
 *   orphaned copy → delete; not editable
 *   extension     → neither
 */
function ruleAccess(rule, ownerLabel) {
  if (rule.owner === "project") return { edit: true, remove: true, locked: "", note: "" };
  if (rule.owner === "rig") {
    return { edit: false, remove: false, locked: `From the ${ownerLabel} rig: on/off only.`, note: "" };
  }
  if (rule.orphaned) return { edit: false, remove: true, locked: "A copy of a global rule this machine no longer has. Turn it off or delete it.", note: "" };
  return { edit: true, remove: false, locked: "", note: "Global: edits reach other projects as they next open." };
}

function enrichRule(rule, extensionNames) {
  if (!rule) return null;
  const label = ownerLabel(rule, extensionNames);
  return { ...rule, pattern: readableRule(rule), ownerLabel: label, access: ruleAccess(rule, label) };
}

// A rule the filter keeps: its pattern (readable or raw), note or owner
// holds the text, in any case.
function kept(filter) {
  const text = filter.trim().toLowerCase();
  if (!text) return () => true;
  return (r) => [r.pattern.text, r.scheme, r.host, r.port, r.path, r.note, r.ownerLabel].some((field) => field.toLowerCase().includes(text));
}

const RELOAD_ON = new Set(["scope_rule_not_found", "global_scope_rule_not_found", "scope_rule_owner_forbids"]);

/**
 * Whether a refused rule write read the scope again: the rule is gone or
 * its owner forbids the change. The rule modal toasts these and closes.
 */
export const reloadsOn = (err) => RELOAD_ON.has(err?.code);

/**
 * A refused rule write as the rule modal's toast reads it after "Failed to
 * …: ": never the route or code. The service's message, the app's own
 * refusal, or "" when there is nothing to add.
 */
export function ruleErrorText(err) {
  if (err?.code === "scope_rule_owner_forbids") return "its owner doesn't allow it";
  if (err?.code === "scope_rule_not_found" || err?.code === "global_scope_rule_not_found") return "the rule is gone";
  if (err?.name !== "ServiceError") return err?.message ?? "";
  return serviceErrorMessage(err, "");
}

/**
 * The pattern errors of a save the service refused as `invalid_scope_rule`,
 * by field (`{host: {message, position}, …}`), or null for any other error.
 */
export function fieldErrors(err) {
  return err?.code === "invalid_scope_rule" ? patternErrors(err.body?.patterns) : null;
}

export function createScopeStore(api, { extensionNames = readable(new Map()), testDelay = 300 } = {}) {
  const initial = () => ({ loaded: false, enabled: true, defaultPolicy: "out", rules: [], filter: "", testUrl: "", test: null, decidingId: null });
  const store = writable(initial());

  // The Test strip's check: sent `testDelay` ms after the URL last changed,
  // and at once when the scope changes. Each run bumps `testRun`, so only
  // the newest check's answer lands. A blank URL, or one the service can't
  // parse (or any refusal), shows no verdict.
  let testTimer = null;
  let testRun = 0;
  const showTest = (test, decidingId) => store.update((state) => ({ ...state, test, decidingId }));
  function stopTest() {
    clearTimeout(testTimer);
    testRun++;
  }
  function test(delay) {
    stopTest();
    if (!get(store).testUrl.trim()) return showTest(null, null);
    testTimer = setTimeout(runTest, delay);
  }
  async function runTest() {
    const thisRun = ++testRun;
    try {
      const { rule, ...answer } = await api.check(withScheme(get(store).testUrl));
      if (thisRun === testRun) showTest(answer, rule?.id ?? null);
    } catch {
      if (thisRun === testRun) showTest(null, null);
    }
  }

  const apply = (scope) => store.update((state) => ({ ...state, ...scope, loaded: true }));

  // Bumped by clear, so a read a project switch superseded drops its answer
  // instead of showing the last project's scope.
  let generation = 0;
  async function read() {
    const thisRun = generation;
    const scope = await api.scope();
    if (thisRun === generation) {
      apply(scope);
      test(0);
    }
  }

  // A write that answers the whole scope shows that answer, unless a project
  // switch came between. A refusal throws and leaves the state as it was.
  async function write(call) {
    const thisRun = generation;
    const scope = await call();
    if (thisRun === generation) apply(scope);
  }

  // Shows the rule the service answered in place of the one it replaces. A
  // rule a scope.updated removed meanwhile stays gone.
  const replaceRule = (answered) => store.update((state) => ({ ...state, rules: state.rules.map((r) => (r.id === answered.id ? answered : r)) }));

  // A rule write the service refuses because the rule is gone or its owner
  // forbids the change reads the scope again before it throws, so the page
  // shows what is there.
  async function settle(call) {
    try {
      return await call();
    } catch (err) {
      if (reloadsOn(err)) await read().catch(() => {});
      throw err;
    }
  }


  // Cache rule enrichment, filtering, and section sorting so Compass testUrl
  // keystrokes do not recreate rule arrays or recompile sitemap scope regexes.
  let lastRulesRef = null;
  let lastNamesRef = null;
  let lastFilter = null;
  let lastEnabled = null;
  let lastPolicy = null;
  let cachedRows = [];
  let cachedSections = [];
  let cachedIncludesIdle = false;

  const view = derived([store, extensionNames], ([state, names]) => {
    const rulesOrExtChanged = state.rules !== lastRulesRef || names !== lastNamesRef;
    if (rulesOrExtChanged) {
      cachedRows = state.rules.map((rule) => enrichRule(rule, names));
    }
    if (rulesOrExtChanged || state.filter !== lastFilter) {
      const shown = cachedRows.filter(kept(state.filter));
      cachedSections = SECTIONS.map(({ key, title, holds }) => ({
        key,
        title,
        rules: shown.filter(holds).sort(byPattern),
      }));
    }
    if (rulesOrExtChanged || state.enabled !== lastEnabled || state.defaultPolicy !== lastPolicy) {
      cachedIncludesIdle = includesIdle({
        ...state,
        rules: state.rules.filter((r) => r.owner !== "global"),
      });
    }
    lastRulesRef = state.rules;
    lastNamesRef = names;
    lastFilter = state.filter;
    lastEnabled = state.enabled;
    lastPolicy = state.defaultPolicy;
    return {
      loaded: state.loaded,
      enabled: state.enabled,
      defaultPolicy: state.defaultPolicy,
      rules: cachedRows,
      filter: state.filter,
      testUrl: state.testUrl,
      test: state.test,
      decidingId: state.decidingId,
      // The Include section's rules decide nothing, whatever the filter shows.
      includesIdle: cachedIncludesIdle,
      sections: cachedSections,
    };
  });

  return {
    subscribe: view.subscribe,

    /** The client bound to its connection now, for a multi-step action (boundAction.js). */
    bind: () => api.bind?.(),

    /** Reads the open project's scope afresh. */
    load: read,

    /** Hydrates the open project's scope directly from a GET /project/bootstrap snapshot. */
    hydrate(scope) {
      if (!scope) return read();
      generation++;
      apply(toScope(scope));
      test(0);
    },

    /** Reads the scope again in place after a stream reset, keeping the filter and the test URL. */
    resync: read,

    /** Forgets the last project's scope and the tested URL. */
    clear() {
      generation++;
      stopTest();
      store.set(initial());
    },

    /** A scope.updated event: the whole scope, as GET /scope answers it. The URL in the Test strip is tested again. */
    onUpdated(scope) {
      apply(toScope(scope));
      test(0);
    },

    /** The toolbar's Scope switch. */
    setEnabled: (enabled) => write(() => api.setEnabled(enabled)),

    /** The toolbar's Default policy: "in" (Include) or "out" (Exclude). */
    setDefaultPolicy: (policy) => write(() => api.setDefaultPolicy(policy)),

    /**
     * Turns a rule on or off, whoever owns it, and shows the rule the
     * service answers. A rule a scope.updated removed meanwhile stays gone.
     */
    setRuleEnabled: (id, enabled) =>
      settle(async () => {
        const thisRun = generation;
        const answered = await api.updateRule(id, { enabled });
        if (thisRun === generation) replaceRule(answered);
      }),

    /**
     * The rule modal's save: `draft` is `{action, scheme, host, port, path,
     * note}`. With no `rule` it adds a project rule; a project rule is
     * updated; a global copy's edit goes to this machine's global rule (its
     * copy follows from scope.updated). The draft's on/off is never sent.
     * A rule its owner doesn't let the project edit is refused here.
     */
    saveRule: (rule, draft) =>
      settle(async () => {
        const fields = ruleFields(draft);
        if (rule && !rule.access?.edit) throw new Error("This rule can't be edited here");
        const thisRun = generation;
        if (!rule) {
          const added = await api.createRule(fields);
          if (thisRun === generation) store.update((state) => ({ ...state, rules: state.rules.some((r) => r.id === added.id) ? state.rules : [...state.rules, added] }));
          return enrichRule(added, get(extensionNames));
        } else if (rule.owner === "global") {
          return await api.updateGlobal(rule.ownerId, fields);
        } else {
          const answered = await api.updateRule(rule.id, fields);
          if (thisRun === generation) replaceRule(answered);
          return enrichRule(answered, get(extensionNames));
        }
      }),

    /**
     * Puts a URL in or out of scope via POST /scope/url, updating the store's
     * rules immediately unless a project switch superseded the call. Enriches
     * returned rules (`deleted`, `added`, `enabled`, `blockedBy`) with
     * `ownerLabel`, readable `pattern`, and `access`.
     */
    async putURL(url, status) {
      const thisRun = generation;
      const result = await api.putURL(withScheme(url), status);
      if (thisRun === generation) {
        store.update((state) => {
          let rules = state.rules;
          if (result.deleted) rules = rules.filter((r) => r.id !== result.deleted.id);
          if (result.enabled) rules = rules.map((r) => (r.id === result.enabled.id ? result.enabled : r));
          if (result.added && !rules.some((r) => r.id === result.added.id)) rules = [...rules, result.added];
          return { ...state, rules };
        });
      }
      const names = get(extensionNames);
      return {
        ...result,
        deleted: enrichRule(result.deleted, names),
        added: enrichRule(result.added, names),
        enabled: enrichRule(result.enabled, names),
        blockedBy: enrichRule(result.blockedBy, names),
      };
    },

    /** The rule modal's Delete: a project rule or an orphaned copy. */
    deleteRule: (rule) =>
      settle(async () => {
        if (!rule?.access?.remove) throw new Error("This rule can't be deleted here");
        const thisRun = generation;
        await api.deleteRule(rule.id);
        if (thisRun === generation) store.update((state) => ({ ...state, rules: state.rules.filter((r) => r.id !== rule.id) }));
      }),

    /**
     * Checks a URL against the live scope without modifying Compass's Test
     * strip state. Enriches the deciding `rule` (if any) with `ownerLabel`
     * and readable `pattern`.
     */
    async check(url) {
      const answer = await api.check(withScheme(url));
      if (!answer.rule) return answer;
      return {
        ...answer,
        rule: enrichRule(answer.rule, get(extensionNames)),
      };
    },

    /**
     * The rule modal's dry-run check of a draft against the From URL
     * (https when it names no scheme): `{valid, errors (by part), testedUrl, matches (null when the
     * URL doesn't parse)}`. The draft's note and on/off are never sent.
     */
    checkRule: (draft, url) => api.checkRule(draft, withScheme(url)),

    /** The toolbar's Filter rules… text. */
    setFilter(filter) {
      store.update((state) => ({ ...state, filter }));
    },

    /** The Test strip's URL; the check follows once typing stops. */
    setTestUrl(testUrl) {
      store.update((state) => ({ ...state, testUrl }));
      test(testDelay);
    },
  };
}
