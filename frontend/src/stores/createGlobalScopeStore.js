// This machine's global scope rules, as Settings › Scope shows them: read
// from the service when the section opens and replaced from each
// scope.globals.updated, so a change from the CLI, another client or
// another project shows live. Every project opened on the machine carries a
// copy of each; a global's own on/off is the starting state of a project's
// new copy, and after that the project decides. Backend calls go through
// the injected `api` (createScopeApi's shape), so tests run against a fake.
// The globals belong to the connected service, so followConnection clears
// them on a connection switch and reads them again for an open section.
import { derived, writable } from "svelte/store";
import { byPattern, readableRule, ruleFields } from "../lib/compass/scopeRules.js";
import { reloadsOn } from "./createScopeStore.js";
import { toGlobalRules } from "./scopeApi.js";

// What the rule modal may do with a global: everything. The open project
// takes a change at once, other projects when they next open.
const ACCESS = { edit: true, remove: true, locked: "", note: "In every project; others take a change as they next open." };

function enrichGlobal(rule) {
  return {
    ...rule,
    owner: "global",
    orphaned: false,
    pattern: readableRule(rule),
    ownerLabel: rule.builtin ? "Built-in" : "Global",
    access: ACCESS,
  };
}

export function createGlobalScopeStore(api) {
  const initial = () => ({ loaded: false, failed: false, rules: [] });
  const store = writable(initial());

  const show = (rules) => store.set({ loaded: true, failed: false, rules });

  // Bumped by clear, so an answer from the last service is dropped.
  let generation = 0;
  // How many Settings › Scope sections are open, which a switch reads for.
  let open = 0;

  // Shows a global the service answered in place of the one it replaces, or
  // as a new one.
  const put = (answered, thisRun) =>
    thisRun === generation &&
    store.update((state) => ({
      ...state,
      rules: state.rules.some((r) => r.id === answered.id) ? state.rules.map((r) => (r.id === answered.id ? answered : r)) : [...state.rules, answered],
    }));

  const view = derived(store, (state) => ({
    loaded: state.loaded,
    failed: state.failed,
    rules: state.rules.map(enrichGlobal).sort(byPattern),
  }));

  async function load() {
    const thisRun = generation;
    try {
      const rules = await api.globals();
      if (thisRun === generation) show(rules);
    } catch (err) {
      if (thisRun === generation) store.update((state) => ({ ...state, failed: true }));
      throw err;
    }
  }

  // A write the service refuses because the global is gone reads the list
  // again before it throws, so the section shows what is there.
  async function settle(call) {
    try {
      return await call();
    } catch (err) {
      if (reloadsOn(err)) await load().catch(() => {});
      throw err;
    }
  }

  return {
    subscribe: view.subscribe,

    /** Reads this machine's globals afresh. */
    load,

    /** Settings › Scope opened: reads the globals, and again after a switch until close. */
    open() {
      open++;
      return load();
    },

    /** Settings › Scope closed. */
    close() {
      open = Math.max(0, open - 1);
    },

    /** A new connection is connected: reads its globals if Settings › Scope is open. */
    reload: () => (open ? load() : Promise.resolve()),

    /** Forgets the last service's globals and drops reads under way. */
    clear() {
      generation++;
      store.set(initial());
    },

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
        const fields = ruleFields(draft);
        const thisRun = generation;
        const answered = rule ? await api.updateGlobal(rule.id, fields) : await api.createGlobal(fields);
        put(answered, thisRun);
        return enrichGlobal(answered);
      }),

    /**
     * A global's own on/off: whether a project's new copy starts on. A
     * project that already has a copy keeps its own choice.
     */
    setRuleEnabled: (id, enabled) =>
      settle(async () => {
        const thisRun = generation;
        put(await api.updateGlobal(id, { enabled }), thisRun);
      }),

    /** The rule modal's Delete: removes the global, and the open project's copy. */
    deleteRule: (rule) =>
      settle(async () => {
        const thisRun = generation;
        await api.deleteGlobal(rule.id);
        if (thisRun === generation) store.update((state) => ({ ...state, rules: state.rules.filter((r) => r.id !== rule.id) }));
      }),

    /** Reset built-ins: restores the shipped noise rules and shows every global. */
    async resetBuiltins() {
      const thisRun = generation;
      const rules = await api.resetBuiltins();
      if (thisRun === generation) show(rules);
    },
  };
}

/**
 * Keeps `globalStore` on the connected service, as serviceUpdate.js's
 * followConnection does: a new session or connection clears it, and each
 * time a session is connected the store reads again if Settings › Scope is
 * open. A failed read shows as the store's `failed`.
 */
export function followConnection(connectionStore, globalStore) {
  let prevId = null;
  let prevSession = null;
  let prevPhase = null;
  return connectionStore.subscribe((state) => {
    const id = state.connection?.id ?? null;
    const session = state.session ?? 0;
    const first = prevSession === null;
    const switched = !first && (id !== prevId || session !== prevSession);
    if (switched) globalStore.clear();
    const entered = state.phase === "connected" && (prevPhase !== "connected" || switched);
    prevId = id;
    prevSession = session;
    prevPhase = state.phase;
    if (entered && !first) globalStore.reload().catch(() => {});
  });
}
