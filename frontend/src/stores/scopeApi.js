// Compass's api over the service client: each call reads or writes a scope
// route of the control API and maps its snake_case answer to the shape
// createScopeStore keeps. toScope is exported for the scope.updated event,
// which carries the same body as GET /scope.

// The fields a project rule and a global share.
const toRule = (r) => ({
  id: r.id,
  action: r.action,
  scheme: r.scheme ?? "",
  host: r.host ?? "",
  port: r.port ?? "",
  path: r.path ?? "",
  enabled: r.enabled !== false,
  note: r.note ?? "",
  builtin: r.builtin === true,
});

/**
 * A rule body as the store keeps it. `ownerId` is the global's UUID or the
 * extension's id; `orphaned` and `builtin` are only ever true on a global
 * copy.
 */
export function toScopeRule(r) {
  return { ...toRule(r), owner: r.owner, ownerId: r.owner_id ?? "", orphaned: r.orphaned === true };
}

/**
 * One of this machine's global scope rules (a GET /scope/globals item):
 * `id` is its UUID; `enabled` is the starting state of a project's new copy.
 */
export const toGlobalRule = toRule;

/** GET /scope/globals, or a scope.globals.updated event: the globals. */
export function toGlobalRules(body) {
  return (body?.items ?? []).map(toGlobalRule);
}

/** GET /scope, or a scope.updated event: `{enabled, defaultPolicy: "in" | "out", rules}`. */
export function toScope(s) {
  return {
    enabled: s.enabled !== false,
    defaultPolicy: s.default,
    rules: (s.rules ?? []).map(toScopeRule),
  };
}

/**
 * Pattern errors (`[{part, message, position}]`, from the dry-run check or an
 * `invalid_scope_rule` refusal) by part: `{host: {message, position}, …}`.
 * `position` is the service's byte offset, or -1.
 */
export function patternErrors(patterns) {
  return Object.fromEntries((patterns ?? []).map(({ part, message, position }) => [part, { message: message ?? "", position: position ?? -1 }]));
}

export function createScopeApi(client) {
  return {
    /** The client bound to its connection now, for a multi-step action (boundAction.js). */
    bind: () => client.bind?.(),

    async scope() {
      return toScope(await client.get("/scope"));
    },

    /** POST /scope/enabled: switches scope on or off; answers the scope. */
    async setEnabled(enabled) {
      return toScope(await client.post("/scope/enabled", { enabled }));
    },

    /** POST /scope/default: the default policy, "in" or "out"; answers the scope. */
    async setDefaultPolicy(policy) {
      return toScope(await client.post("/scope/default", { default: policy }));
    },

    /**
     * POST /scope/rules/{id} with only `enabled`, which the project may
     * change on any rule, whoever owns it; answers the rule.
     */
    async setRuleEnabled(id, enabled) {
      return toScopeRule(await client.post(`/scope/rules/${id}`, { enabled }));
    },

    /** POST /scope/rules: adds a project rule from `fields`; answers the rule. */
    async createRule(fields) {
      return toScopeRule(await client.post("/scope/rules", fields));
    },

    /** POST /scope/rules/{id} with the fields to change; answers the rule. */
    async updateRule(id, fields) {
      return toScopeRule(await client.post(`/scope/rules/${id}`, fields));
    },

    /** DELETE /scope/rules/{id}: a project rule or an orphaned copy; answers the rule. */
    async deleteRule(id) {
      return toScopeRule(await client.del(`/scope/rules/${id}`));
    },

    /** GET /scope/globals: this machine's global rules. */
    async globals() {
      return toGlobalRules(await client.get("/scope/globals"));
    },

    /** POST /scope/globals: adds a global rule (on unless `enabled` is false); answers it. */
    async createGlobal(fields) {
      return toGlobalRule(await client.post("/scope/globals", fields));
    },

    /**
     * POST /scope/globals/{id}: changes this machine's global rule, and with
     * it the open project's copy (scope.updated follows); answers the rule.
     */
    async updateGlobal(id, fields) {
      return toGlobalRule(await client.post(`/scope/globals/${id}`, fields));
    },

    /** DELETE /scope/globals/{id}: removes a global rule and the open project's copy; answers the rule. */
    async deleteGlobal(id) {
      return toGlobalRule(await client.del(`/scope/globals/${id}`));
    },

    /** POST /scope/globals/reset: restores the shipped built-ins; answers every global. */
    async resetBuiltins() {
      return toGlobalRules(await client.post("/scope/globals/reset"));
    },

    /**
     * POST /scope/rules/check: the dry-run check of a draft's patterns
     * (action and patterns only) and, when `url` parses, whether the draft
     * matches it. `errors` holds each refused pattern by part, as
     * `{message, position}`; `matches` is null when the URL doesn't parse.
     */
    async checkRule(draft, url) {
      const { action, scheme, host, port, path } = draft;
      const answer = await client.post("/scope/rules/check", { action, scheme, host, port, path, url });
      return {
        valid: answer.valid === true,
        errors: patternErrors(answer.patterns),
        testedUrl: answer.tested_url ?? "",
        matches: typeof answer.matches === "boolean" ? answer.matches : null,
      };
    },

    /**
     * POST /scope/check: the rules' answer for a URL, even with scope
     * switched off. `rule` is the
     * rule that decided, or null when the default policy did.
     */
    async check(url) {
      const answer = await client.post("/scope/check", { url });
      return {
        inScope: answer.in_scope === true,
        testedUrl: answer.tested_url ?? "",
        scopeEnabled: answer.scope_enabled !== false,
        rule: answer.rule ? toScopeRule(answer.rule) : null,
      };
    },

    /**
     * POST /scope/url: puts a URL (such as a sitemap node) in or out of scope
     * by changing the project's rules; answers what changed and where the URL
     * falls afterwards.
     */
    async putURL(url, status) {
      const answer = await client.post("/scope/url", { url, status });
      return {
        testedUrl: answer.tested_url ?? "",
        status: answer.status ?? status,
        inScope: answer.in_scope === true,
        deleted: answer.deleted ? toScopeRule(answer.deleted) : null,
        added: answer.added ? toScopeRule(answer.added) : null,
        enabled: answer.enabled ? toScopeRule(answer.enabled) : null,
        blockedBy: answer.blocked_by ? toScopeRule(answer.blocked_by) : null,
      };
    },
  };
}
