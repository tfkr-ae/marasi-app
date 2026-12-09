// This machine's global scope rules, as Settings › Scope shows them: read
// from the service when the section opens and replaced from each
// scope.globals.updated, so a change from the CLI, another client or
// another project shows live. Every project opened on the machine carries a
// copy of each; a global's own on/off is the starting state of a project's
// new copy, and after that the project decides. Backend calls go through
// the injected `api` (createScopeApi's shape), so tests run against a fake.
import { derived, writable } from "svelte/store";
import { readableRule } from "../lib/compass/scopeRules.js";
import { toGlobalRules } from "./scopeApi.js";

// What the rule modal may do with a global: everything. The open project
// takes a change at once, other projects when they next open.
const ACCESS = { edit: true, remove: true, locked: "", note: "Every project on this machine carries it. Other projects take a change when they next open." };

const byPattern = (a, b) => (a.pattern.text < b.pattern.text ? -1 : a.pattern.text > b.pattern.text ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function createGlobalScopeStore(api) {
  const store = writable({ loaded: false, rules: [] });

  const show = (rules) => store.set({ loaded: true, rules });

  // Shows a global the service answered in place of the one it replaces, or
  // as a new one.
  const put = (answered) =>
    store.update((state) => ({
      ...state,
      rules: state.rules.some((r) => r.id === answered.id) ? state.rules.map((r) => (r.id === answered.id ? answered : r)) : [...state.rules, answered],
    }));

  const view = derived(store, (state) => ({
    loaded: state.loaded,
    rules: state.rules
      .map((rule) => ({ ...rule, owner: "global", orphaned: false, pattern: readableRule(rule), ownerLabel: rule.builtin ? "Built-in" : "Global", access: ACCESS }))
      .sort(byPattern),
  }));

  async function load() {
    show(await api.globals());
  }

  // A write the service refuses because the global is gone reads the list
  // again before it throws, so the section shows what is there.
  async function settle(call) {
    try {
      return await call();
    } catch (err) {
      if (err?.code === "global_scope_rule_not_found") await load().catch(() => {});
      throw err;
    }
  }

  return {
    subscribe: view.subscribe,

    /** Reads this machine's globals afresh. */
    load,

    /** A scope.globals.updated event: every global, as GET /scope/globals answers. */
    onUpdated(body) {
      show(toGlobalRules(body));
    },

    /**
     * The rule modal's save: `draft` is `{action, scheme, host, port, path,
     * note}`. With no `rule` it adds a global; else it changes that global.
     * The draft's on/off is never sent.
     */
    saveRule: (rule, draft) =>
      settle(async () => {
        const { action, scheme, host, port, path, note } = draft;
        const fields = { action, scheme, host, port, path, note };
        put(rule ? await api.updateGlobal(rule.id, fields) : await api.createGlobal(fields));
      }),

    /**
     * A global's own on/off: whether a project's new copy starts on. A
     * project that already has a copy keeps its own choice.
     */
    setRuleEnabled: (id, enabled) => settle(async () => put(await api.updateGlobal(id, { enabled }))),

    /** The rule modal's Delete: removes the global, and the open project's copy. */
    deleteRule: (rule) =>
      settle(async () => {
        await api.deleteGlobal(rule.id);
        store.update((state) => ({ ...state, rules: state.rules.filter((r) => r.id !== rule.id) }));
      }),

    /** Reset built-ins: restores the shipped noise rules and shows every global. */
    async resetBuiltins() {
      show(await api.resetBuiltins());
    },
  };
}
