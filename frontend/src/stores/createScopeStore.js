// Compass's data: the open project's scope rules, its default policy and
// the scope switch, read from the service and replaced from each
// scope.updated, and what Compass shows of them: the rules under Exclude,
// Include and Global, each as a readable pattern with its owner, filtered
// by the toolbar's Filter rules… field. Backend calls go through the
// injected `api` (createScopeApi's shape), so tests run against a fake:
//
//   scope() -> {enabled, defaultPolicy, rules}
//
// `extensions` is the extensions list (`[{ID, Name}]`), for the name of the
// extension that owns a rule.
import { derived, readable, writable } from "svelte/store";
import { readableRule } from "../lib/compass/scopeRules.js";
import { toScope } from "./scopeApi.js";

const SECTIONS = [
  { key: "exclude", title: "Exclude", holds: (r) => r.owner !== "global" && r.action === "exclude" },
  { key: "include", title: "Include", holds: (r) => r.owner !== "global" && r.action === "include" },
  { key: "global", title: "Global", holds: (r) => r.owner === "global" },
];

/** Who a rule came from, as the Owner column reads it. */
function ownerLabel(rule, extensionNames) {
  if (rule.owner === "project") return "Project";
  if (rule.owner === "extension") return extensionNames.get(rule.ownerId) ?? "Extension";
  if (rule.orphaned) return "Orphaned";
  return rule.builtin ? "Built-in" : "Global";
}

const byPattern = (a, b) => (a.pattern.text < b.pattern.text ? -1 : a.pattern.text > b.pattern.text ? 1 : a.id - b.id);

// A rule the filter keeps: its pattern (readable or raw), note or owner
// holds the text, in any case.
function kept(filter) {
  const text = filter.trim().toLowerCase();
  if (!text) return () => true;
  return (r) => [r.pattern.text, r.scheme, r.host, r.port, r.path, r.note, r.ownerLabel].some((field) => field.toLowerCase().includes(text));
}

export function createScopeStore(api, { extensions = readable([]) } = {}) {
  const initial = () => ({ loaded: false, enabled: true, defaultPolicy: "out", rules: [], filter: "" });
  const store = writable(initial());

  const apply = (scope) => store.update((state) => ({ ...state, ...scope, loaded: true }));

  // Bumped by clear, so a read a project switch superseded drops its answer
  // instead of showing the last project's scope.
  let generation = 0;
  async function read() {
    const thisRun = generation;
    const scope = await api.scope();
    if (thisRun === generation) apply(scope);
  }

  // A write that answers the whole scope shows that answer, unless a project
  // switch came between. A refusal throws and leaves the state as it was.
  async function write(call) {
    const thisRun = generation;
    const scope = await call();
    if (thisRun === generation) apply(scope);
  }

  const view = derived([store, extensions], ([state, list]) => {
    const names = new Map((list ?? []).map((ext) => [ext.ID, ext.Name]));
    const rows = state.rules.map((rule) => ({ ...rule, pattern: readableRule(rule), ownerLabel: ownerLabel(rule, names) }));
    const shown = rows.filter(kept(state.filter));
    return {
      loaded: state.loaded,
      enabled: state.enabled,
      defaultPolicy: state.defaultPolicy,
      filter: state.filter,
      sections: SECTIONS.map(({ key, title, holds }) => ({ key, title, rules: shown.filter(holds).sort(byPattern) })),
    };
  });

  return {
    subscribe: view.subscribe,

    /** Reads the open project's scope afresh. */
    load: read,

    /** Reads the scope again in place after a stream reset, keeping the filter. */
    resync: read,

    /** Forgets the last project's scope. */
    clear() {
      generation++;
      store.set(initial());
    },

    /** A scope.updated event: the whole scope, as GET /scope answers it. */
    onUpdated(scope) {
      apply(toScope(scope));
    },

    /** The toolbar's Scope switch. */
    setEnabled: (enabled) => write(() => api.setEnabled(enabled)),

    /** The toolbar's Default policy: "in" (Include) or "out" (Exclude). */
    setDefaultPolicy: (policy) => write(() => api.setDefaultPolicy(policy)),

    /**
     * Turns a rule on or off, whoever owns it, and shows the rule the
     * service answers. A rule a scope.updated removed meanwhile stays gone.
     */
    async setRuleEnabled(id, enabled) {
      const thisRun = generation;
      const answered = await api.setRuleEnabled(id, enabled);
      if (thisRun !== generation) return;
      store.update((state) => ({ ...state, rules: state.rules.map((r) => (r.id === answered.id ? answered : r)) }));
    },

    /** The toolbar's Filter rules… text. */
    setFilter(filter) {
      store.update((state) => ({ ...state, filter }));
    },
  };
}
