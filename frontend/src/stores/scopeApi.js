// Compass's api over the service client: each call reads or writes a scope
// route of the control API and maps its snake_case answer to the shape
// createScopeStore keeps. toScope is exported for the scope.updated event,
// which carries the same body as GET /scope.

/**
 * A rule body as the store keeps it. `ownerId` is the global's UUID or the
 * extension's id; `orphaned` and `builtin` are only ever true on a global
 * copy.
 */
export function toScopeRule(r) {
  return {
    id: r.id,
    action: r.action,
    scheme: r.scheme ?? "",
    host: r.host ?? "",
    port: r.port ?? "",
    path: r.path ?? "",
    enabled: r.enabled !== false,
    note: r.note ?? "",
    owner: r.owner,
    ownerId: r.owner_id ?? "",
    orphaned: r.orphaned === true,
    builtin: r.builtin === true,
  };
}

/** GET /scope, or a scope.updated event: `{enabled, defaultPolicy: "in" | "out", rules}`. */
export function toScope(s) {
  return {
    enabled: s.enabled !== false,
    defaultPolicy: s.default,
    rules: (s.rules ?? []).map(toScopeRule),
  };
}

export function createScopeApi(client) {
  return {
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

    /**
     * POST /scope/check: the rules' answer for a URL as typed (the service
     * reads no scheme as https), even with scope switched off. `rule` is the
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
  };
}
