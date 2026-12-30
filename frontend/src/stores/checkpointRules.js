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

// The rules, from the /checkpoint/script routes and checkpoint.script.updated.
export const toRules = (script) => ({
  lua: script?.lua_content ?? "",
  digest: script?.digest ?? "",
  state: { status: script?.script_status ?? RULES_READY, error: script?.script_error ?? "" },
});

export function createCheckpointRulesApi(client) {
  return {
    /** The client bound to its connection now, for a multi-step action (boundAction.js). */
    bind: () => client.bind?.(),
    read: async () => toRules(await client.get("/checkpoint/script")),
    // Marasi stores the rules only once they load, and approves them.
    run: async (lua) => toRules(await client.put("/checkpoint/script", { lua_content: lua })),
    approve: async (digest) => toRules(await client.post("/checkpoint/script/approve", { digest })),
  };
}

export function createCheckpointRules(api, { code, applied, state, digest: digestStore = null }) {
  // Digest of the stored rules the researcher last loaded or received.
  let digest = "";
  const setDigest = (next) => {
    digest = next ?? "";
    digestStore?.set(digest);
  };

  // Takes the stored rules, keeping an edit the researcher hasn't applied.
  function take(rules) {
    if (get(code) === get(applied)) code.set(rules.lua);
    applied.set(rules.lua);
    state.set(rules.state);
    setDigest(rules.digest);
  }

  return {
    /** Resets the rules state when leaving a project. */
    clear() {
      code.set("");
      applied.set("");
      state.set(NO_RULES_STATE);
      setDigest("");
    },
    /** Reads the rules into the editor. */
    async load() {
      const rules = await api.read();
      code.set(rules.lua);
      applied.set(rules.lua);
      state.set(rules.state);
      setDigest(rules.digest);
    },
    /** Reads the rules again, keeping an edit the researcher hasn't applied. */
    async resync() {
      take(await api.read());
    },
    /** Takes a script update from checkpoint.script.updated, keeping an unapplied edit. */
    onUpdated(rules) {
      take(rules);
    },
    /**
     * Stores `lua` as the rules and runs them. Rejects with Marasi's
     * lua_error, leaving the stored rules, when they don't load.
     */
    async apply(lua) {
      const rules = await boundAction(api.bind()).step(() => api.run(lua));
      applied.set(rules.lua);
      state.set(rules.state);
      setDigest(rules.digest);
    },
    /**
     * Approves the stored rules with the digest that was reviewed. When the
     * script changed on the service since (409 checkpoint_script_changed),
     * re-reads and shows the new rules instead of approving them. Resolves
     * to whether they were approved.
     */
    async approve() {
      const action = boundAction(api.bind());
      const reviewed = digest;
      if (!reviewed) {
        take(await action.step(() => api.read()));
        return false;
      }
      try {
        take(await action.step(() => api.approve(reviewed)));
        return true;
      } catch (err) {
        if (err?.code !== "checkpoint_script_changed") throw err;
        take(await action.step(() => api.read()));
        return false;
      }
    },
  };
}
