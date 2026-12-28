// Checkpoint's interception rules: the project's Checkpoint script.
// `code` is the rules in the editor, `applied` the rules stored in the
// project (stores.js's checkpointCode and checkpointCodeApplied), and `state`
// whether Marasi runs them (checkpointRulesState). `api` is
// createCheckpointRulesApi's shape, so tests can pass a fake client.
import { get } from "svelte/store";
import { boundAction } from "../lib/service/boundAction.js";

/** Marasi runs the rules (or would, with Checkpoint enabled). */
export const RULES_READY = "ready";
/** The rules came with a project from elsewhere and wait for approval. */
export const RULES_UNTRUSTED = "untrusted_script";
/** The stored rules don't load; `error` says why. */
export const RULES_ERROR = "script_error";

export const NO_RULES_STATE = Object.freeze({ status: RULES_READY, error: "" });

// The rules, from the /checkpoint/script routes.
const toRules = (script) => ({
  lua: script.lua_content ?? "",
  state: { status: script.script_status ?? RULES_READY, error: script.script_error ?? "" },
});

export function createCheckpointRulesApi(client) {
  return {
    /** The client bound to its connection now, for a multi-step action (boundAction.js). */
    bind: () => client.bind?.(),
    read: async () => toRules(await client.get("/checkpoint/script")),
    // Marasi stores the rules only once they load, and approves them.
    run: async (lua) => toRules(await client.put("/checkpoint/script", { lua_content: lua })),
    approve: async () => toRules(await client.post("/checkpoint/script/approve", {})),
  };
}

export function createCheckpointRules(api, { code, applied, state }) {
  // Takes the stored rules, keeping an edit the researcher hasn't applied.
  function take(rules) {
    if (get(code) === get(applied)) code.set(rules.lua);
    applied.set(rules.lua);
    state.set(rules.state);
  }

  return {
    /** Reads the rules into the editor. */
    async load() {
      const rules = await api.read();
      code.set(rules.lua);
      applied.set(rules.lua);
      state.set(rules.state);
    },
    /** Reads the rules again, keeping an edit the researcher hasn't applied. */
    async resync() {
      take(await api.read());
    },
    /**
     * Stores `lua` as the rules and runs them. Rejects with Marasi's
     * lua_error, leaving the stored rules, when they don't load.
     */
    async apply(lua) {
      const rules = await boundAction(api.bind()).step(() => api.run(lua));
      applied.set(rules.lua);
      state.set(rules.state);
    },
    /**
     * Approves the stored rules, so Marasi runs them. Approving names no
     * version, so the rules are read again first: when they are no longer
     * the ones shown, the new ones are shown instead. Resolves to whether
     * they were approved.
     */
    async approve() {
      const action = boundAction(api.bind());
      const now = await action.step(() => api.read());
      const shown = now.lua === get(applied);
      take(shown ? await action.step(() => api.approve()) : now);
      return shown;
    },
  };
}
