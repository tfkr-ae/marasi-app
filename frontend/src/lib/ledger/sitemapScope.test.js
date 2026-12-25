import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { fakeServiceClient } from "../../stores/fakeServiceClient.js";
import { createScopeApi } from "../../stores/scopeApi.js";
import { createScopeStore } from "../../stores/createScopeStore.js";
import { createGlobalScopeStore } from "../../stores/createGlobalScopeStore.js";
import { initialRuleDraft } from "../compass/scopeRules.js";
import { parseSitemapNode } from "./sitemapMenu.js";
import {
  applySitemapDomainScopeAction,
  applySitemapGlobalExclude,
  applySitemapScopeAction,
  createScopeMatcher,
  formatGlobalExcludeToast,
  formatScopeMutationToast,
  formatUnmatchedCapturedToast,
  hasInScopeDescendantRule,
  matchesIncludeRule,
  scopeWriteErrorText,
  sitemapCustomRuleMeta,
  sitemapDomainRuleDraft,
  sitemapParentOrigin,
  sitemapPathToPattern,
  sitemapRuleDraft,
  sitemapTargetLabel,
  UNMATCHED_SKIPPED_MESSAGE,
  undoSitemapGlobalExclude,
  undoSitemapScopeResult,
} from "./sitemapScope.js";

test("sitemapPathToPattern translates {int}, {uuid}, and {hash}, escapes RE2 metacharacters, and appends (/.*)?", () => {
  assert.equal(sitemapPathToPattern(""), "");
  assert.equal(sitemapPathToPattern("/"), "");
  assert.equal(sitemapPathToPattern("/v2/health"), "/v2/health(/.*)?");
  assert.equal(sitemapPathToPattern("/v2/health/"), "/v2/health(/.*)?");
  assert.equal(sitemapPathToPattern("/v2/users/{int}"), "/v2/users/[0-9]+(/.*)?");
  assert.equal(
    sitemapPathToPattern("/billing/{uuid}/invoice"),
    "/billing/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/invoice(/.*)?",
  );
  assert.equal(
    sitemapPathToPattern("/events/{hash}"),
    "/events/([0-9a-fA-F]{32}|[0-9a-fA-F]{40}|[0-9a-fA-F]{64})(/.*)?",
  );
  assert.equal(
    sitemapPathToPattern("/api/v1.0/items+all/{int}/{other}$"),
    "/api/v1\\.0/items\\+all/[0-9]+/\\{other\\}\\$(/.*)?",
  );

  // Verify the compiled regex actually matches concrete paths and subpaths
  const combined = new RegExp(
    `^${sitemapPathToPattern("/users/{int}/sessions/{uuid}/files/{hash}")}$`,
  );
  assert.equal(
    combined.test("/users/42/sessions/550e8400-e29b-41d4-a716-446655440000/files/e3b0c44298fc1c149afbf4c8996fb924"),
    true,
  );
  assert.equal(
    combined.test("/users/42/sessions/550e8400-e29b-41d4-a716-446655440000/files/e3b0c44298fc1c149afbf4c8996fb924/download"),
    true,
  );
  assert.equal(
    combined.test("/users/abc/sessions/550e8400-e29b-41d4-a716-446655440000/files/e3b0c44298fc1c149afbf4c8996fb924"),
    false,
  );
});

test("sitemapRuleDraft builds rule drafts for origins, paths, explicit ports, and placeholder paths", () => {
  assert.deepEqual(sitemapRuleDraft("https://api.acme.test", "include"), {
    action: "include",
    scheme: "",
    host: "api\\.acme\\.test",
    port: "",
    path: "",
    note: "",
  });

  assert.deepEqual(sitemapRuleDraft("https://auth.acme.test:8443/oauth/token", "exclude"), {
    action: "exclude",
    scheme: "",
    host: "auth\\.acme\\.test",
    port: "8443",
    path: "/oauth/token(/.*)?",
    note: "",
  });

  assert.deepEqual(sitemapRuleDraft("https://api.acme.test/v2/users/{int}", "exclude"), {
    action: "exclude",
    scheme: "",
    host: "api\\.acme\\.test",
    port: "",
    path: "/v2/users/[0-9]+(/.*)?",
    note: "",
  });

  assert.equal(sitemapTargetLabel("https://api.acme.test"), "api.acme.test");
  assert.equal(sitemapTargetLabel("https://auth.acme.test:8443/oauth"), "auth.acme.test:8443/oauth");
});

test("formatScopeMutationToast formats normal mutations with Undo", () => {
  const rule = (action) => ({ id: 10, action, owner: "project", host: "api\\.acme\\.test", path: "" });

  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test",
      status: "in",
      result: { added: rule("include"), deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "out",
    }),
    { kind: "neutral", message: "Included api.acme.test", action: { label: "Undo", type: "undo" } },
  );

  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test/v2/health",
      status: "out",
      result: { added: rule("exclude"), deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "out",
    }),
    { kind: "neutral", message: "Excluded api.acme.test/v2/health", action: { label: "Undo", type: "undo" } },
  );

  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test/v2/health",
      status: "in",
      result: { added: null, deleted: rule("exclude"), enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "in",
    }),
    { kind: "neutral", message: "Removed exclude rule for api.acme.test/v2/health", action: { label: "Undo", type: "undo" } },
  );

  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test",
      status: "out",
      result: { added: null, deleted: rule("include"), enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "out",
    }),
    { kind: "neutral", message: "Removed include rule for api.acme.test", action: { label: "Undo", type: "undo" } },
  );

  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test",
      status: "in",
      result: { added: null, deleted: null, enabled: rule("include"), blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "out",
    }),
    { kind: "neutral", message: "Re-enabled include rule for api.acme.test", action: { label: "Undo", type: "undo" } },
  );

  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test",
      status: "out",
      result: { added: null, deleted: null, enabled: rule("exclude"), blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "out",
    }),
    { kind: "neutral", message: "Re-enabled exclude rule for api.acme.test", action: { label: "Undo", type: "undo" } },
  );
});

test("formatScopeMutationToast formats blocked_by warnings, Scope-off hints, Includes-idle hints, and no-ops", () => {
  const addedInclude = { id: 10, action: "include", owner: "project", host: "analytics\\.google\\.com", path: "" };

  // blocked_by warning takes priority
  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "analytics.google.com",
      status: "in",
      result: {
        added: addedInclude,
        deleted: null,
        enabled: null,
        blockedBy: {
          id: 4,
          action: "exclude",
          owner: "global",
          builtin: true,
          ownerLabel: "Built-in",
          pattern: { text: "*.analytics.google.com" },
        },
      },
      scopeEnabled: true,
      defaultPolicy: "out",
    }),
    {
      kind: "warning",
      message: "Blocked by Built-in: *.analytics.google.com",
      action: { label: "Open in Compass", type: "open-compass" },
    },
  );

  // Scope is off
  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test",
      status: "out",
      result: { added: { id: 11, action: "exclude" }, deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: false,
      defaultPolicy: "out",
    }),
    {
      kind: "neutral",
      message: "Excluded api.acme.test · scope is off",
      action: { label: "Turn scope on", type: "enable-scope" },
    },
  );

  // Primary toast stays simple (Included … + Undo) even when defaultPolicy is "in"
  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test",
      status: "in",
      result: { added: addedInclude, deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "in",
    }),
    {
      kind: "neutral",
      message: "Included api.acme.test",
      action: { label: "Undo", type: "undo" },
    },
  );

  // No-op when scope on & default out
  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test",
      status: "in",
      result: { added: null, deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "out",
    }),
    { kind: "neutral", message: "Already in scope: api.acme.test", action: null },
  );

  // No-op when scope is off offers Turn scope on
  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test",
      status: "in",
      result: { added: null, deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: false,
      defaultPolicy: "out",
    }),
    {
      kind: "neutral",
      message: "Already in scope: api.acme.test · scope is off",
      action: { label: "Turn scope on", type: "enable-scope" },
    },
  );

  // No-op when status "in" and defaultPolicy "in" stays simple
  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test",
      status: "in",
      result: { added: null, deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "in",
    }),
    { kind: "neutral", message: "Already in scope: api.acme.test", action: null },
  );
});

test("formatUnmatchedCapturedToast returns a sticky reminder only when adding/enabling an include while unmatched is in", () => {
  const addedInclude = { id: 10, action: "include", owner: "project", host: "api\\.acme\\.test", path: "" };

  assert.deepEqual(
    formatUnmatchedCapturedToast({
      status: "in",
      result: { added: addedInclude, deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "in",
    }),
    {
      kind: "neutral",
      sticky: true,
      message: "Unmatched traffic still captured",
      action: { label: "Toggle", type: "set-policy-out" },
    },
  );

  // Re-enabling a disabled include rule also triggers the reminder
  assert.equal(
    formatUnmatchedCapturedToast({
      status: "in",
      result: { added: null, deleted: null, enabled: addedInclude, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "in",
    })?.sticky,
    true,
  );

  // Not shown when defaultPolicy is "out", scope is off, excluding, blocked, or only removing an exclude rule
  assert.equal(
    formatUnmatchedCapturedToast({
      status: "in",
      result: { added: addedInclude, deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "out",
    }),
    null,
  );
  assert.equal(
    formatUnmatchedCapturedToast({
      status: "in",
      result: { added: addedInclude, deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: false,
      defaultPolicy: "in",
    }),
    null,
  );
  assert.equal(
    formatUnmatchedCapturedToast({
      status: "out",
      result: { added: { id: 11, action: "exclude" }, deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "in",
    }),
    null,
  );
  assert.equal(
    formatUnmatchedCapturedToast({
      status: "in",
      result: { added: addedInclude, deleted: null, enabled: null, blockedBy: { id: 4, action: "exclude" } },
      scopeEnabled: true,
      defaultPolicy: "in",
    }),
    null,
  );
  assert.equal(
    formatUnmatchedCapturedToast({
      status: "in",
      result: { added: null, deleted: { id: 5, action: "exclude" }, enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "in",
    }),
    null,
  );

  assert.equal(UNMATCHED_SKIPPED_MESSAGE, "Unmatched traffic is now skipped");
});

test("hasInScopeDescendantRule detects partial scope for origins and parent paths, respecting port, disabled rules, and broad excludes", () => {
  const pathInclude = ruleBody({
    id: 1,
    action: "include",
    host: "127\\.0\\.0\\.1",
    port: "19082",
    path: "/nitro/v1(/.*)?",
  });
  const scopeOn = { enabled: true, defaultPolicy: "out", rules: [pathInclude] };

  assert.equal(hasInScopeDescendantRule({ Name: "http://127.0.0.1:19082", HasChildren: true }, scopeOn), true);
  assert.equal(hasInScopeDescendantRule({ Name: "http://127.0.0.1:19082/nitro", HasChildren: true }, scopeOn), true);
  assert.equal(hasInScopeDescendantRule({ Name: "http://127.0.0.1:19082/other", HasChildren: true }, scopeOn), false);
  assert.equal(hasInScopeDescendantRule({ Name: "http://127.0.0.1:22222", HasChildren: true }, scopeOn), false);
  assert.equal(hasInScopeDescendantRule({ Name: "http://127.0.0.1:19082", HasChildren: false }, scopeOn), false);
  assert.equal(hasInScopeDescendantRule({ Name: "http://127.0.0.1:19082", HasChildren: true }, { ...scopeOn, enabled: false }), false);
  assert.equal(
    hasInScopeDescendantRule(
      { Name: "http://127.0.0.1:19082", HasChildren: true },
      { ...scopeOn, rules: [{ ...pathInclude, enabled: false }] },
    ),
    false,
  );

  // Broad host-wide exclude overrides the path include, so nothing under the host is in scope.
  const hostExclude = ruleBody({ id: 2, action: "exclude", host: "127\\.0\\.0\\.1", port: "19082", path: "" });
  assert.equal(
    hasInScopeDescendantRule(
      { Name: "http://127.0.0.1:19082", HasChildren: true },
      { ...scopeOn, rules: [pathInclude, hostExclude] },
    ),
    false,
  );
});

const ruleBody = (fields) => ({
  scheme: "",
  host: "",
  port: "",
  path: "",
  enabled: true,
  note: "",
  owner: "project",
  owner_id: "",
  builtin: false,
  orphaned: false,
  ...fields,
});

function createFakeScopeHarness({ rules = [], enabled = true, defaultPolicy = "out", extensions = [] } = {}) {
  let nextId = 100;
  let currentRules = rules.map((r) => ({ ...r }));

  const matchPart = (pat, val) => (!pat ? true : new RegExp(`^(?:${pat})$`).test(val ?? ""));
  const evalCheck = (urlStr) => {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();
    const port = u.port || "";
    const path = u.pathname || "/";
    for (const r of currentRules) {
      if (r.enabled && r.action === "exclude" && matchPart(r.scheme, u.protocol.slice(0, -1)) && matchPart(r.host, host) && matchPart(r.port, port) && matchPart(r.path, path)) {
        return { in_scope: false, tested_url: urlStr, scope_enabled: enabled, rule: r };
      }
    }
    for (const r of currentRules) {
      if (r.enabled && r.action === "include" && matchPart(r.scheme, u.protocol.slice(0, -1)) && matchPart(r.host, host) && matchPart(r.port, port) && matchPart(r.path, path)) {
        return { in_scope: true, tested_url: urlStr, scope_enabled: enabled, rule: r };
      }
    }
    return { in_scope: defaultPolicy === "in", tested_url: urlStr, scope_enabled: enabled, rule: null };
  };

  const client = fakeServiceClient({
    "GET /scope": () => ({ enabled, default: defaultPolicy, rules: currentRules }),
    "POST /scope/url": (_q, body) => {
      const added = ruleBody({
        id: nextId++,
        action: body.status === "in" ? "include" : "exclude",
        host: new URL(body.url).hostname.replace(/\./g, "\\."),
      });
      currentRules.push(added);
      const decision = evalCheck(body.url);
      return {
        tested_url: body.url,
        status: body.status,
        in_scope: decision.in_scope,
        deleted: null,
        added,
        enabled: null,
        blocked_by: decision.in_scope !== (body.status === "in") ? decision.rule : null,
      };
    },
    "POST /scope/rules": (_q, body) => {
      const created = ruleBody({ id: nextId++, ...body });
      currentRules.push(created);
      return created;
    },
    "POST /scope/rules/:id": (_q, body) => {
      // handled dynamically below
      return body;
    },
    "POST /scope/check": (_q, body) => evalCheck(body.url),
  });

  // Wrap client.post and client.del to support dynamic /scope/rules/{id} paths
  const origPost = client.post;
  const origDel = client.del;
  client.post = async (path, body, query) => {
    const m = path.match(/^\/scope\/rules\/(\d+)$/);
    if (m) {
      client.calls.push({ method: "POST", path, query, body });
      const id = Number(m[1]);
      const idx = currentRules.findIndex((r) => r.id === id);
      currentRules[idx] = { ...currentRules[idx], ...body };
      return currentRules[idx];
    }
    return origPost(path, body, query);
  };
  client.del = async (path, query) => {
    const m = path.match(/^\/scope\/rules\/(\d+)$/);
    if (m) {
      client.calls.push({ method: "DELETE", path, query, body: undefined });
      const id = Number(m[1]);
      const idx = currentRules.findIndex((r) => r.id === id);
      const [removed] = currentRules.splice(idx, 1);
      return removed;
    }
    return origDel(path, query);
  };

  const scopeStore = createScopeStore(createScopeApi(client), { extensions: writable(extensions) });
  return { client, scopeStore, getRules: () => currentRules };
}

test("applySitemapScopeAction uses POST /scope/url for ordinary nodes and undoSitemapScopeResult reverses added, enabled, and deleted rules", async () => {
  const { client, scopeStore } = createFakeScopeHarness();
  await scopeStore.load();

  const res = await applySitemapScopeAction({
    scopeStore,
    node: { Name: "https://api.acme.test" },
    status: "in",
  });
  assert.equal(client.calls.at(-1).path, "/scope/url");
  assert.equal(res.added.id, 100);
  assert.equal(get(scopeStore).rules.some((r) => r.id === 100), true);

  // Undo deletes the added rule
  await undoSitemapScopeResult({ scopeStore, result: res });
  assert.equal(client.calls.at(-1).method, "DELETE");
  assert.equal(client.calls.at(-1).path, "/scope/rules/100");
  assert.equal(get(scopeStore).rules.some((r) => r.id === 100), false);
});

test("applySitemapScopeAction translates placeholder paths into RE2 via POST /scope/rules, checks sample URL for blocked_by, deduplicates, and undoes cleanly", async () => {
  const builtinExclude = ruleBody({
    id: 4,
    action: "exclude",
    host: "(.*\\.)?analytics\\.google\\.com",
    owner: "global",
    owner_id: "g-builtin",
    builtin: true,
  });
  const disabledExclude = ruleBody({
    id: 5,
    action: "exclude",
    host: "api\\.acme\\.test",
    path: "/v2/orders/[0-9]+(/.*)?",
    enabled: false,
  });
  const { client, scopeStore } = createFakeScopeHarness({
    rules: [builtinExclude, disabledExclude],
    defaultPolicy: "out",
  });
  await scopeStore.load();

  // 1. Create RE2 exclude rule for {int} path + Undo
  const created = await applySitemapScopeAction({
    scopeStore,
    node: { Name: "https://api.acme.test/v2/users/{int}" },
    status: "out",
  });
  assert.equal(client.calls.some((c) => c.path === "/scope/url"), false);
  assert.deepEqual(
    client.calls.find((c) => c.path === "/scope/rules").body,
    {
      action: "exclude",
      scheme: "",
      host: "api\\.acme\\.test",
      port: "",
      path: "/v2/users/[0-9]+(/.*)?",
      note: "",
    },
  );
  assert.equal(client.calls.at(-1).path, "/scope/check");
  assert.equal(client.calls.at(-1).body.url, "https://api.acme.test/v2/users/1");
  assert.equal(created.inScope, false);
  assert.equal(created.blockedBy, null);
  assert.ok(created.added);

  // 2. Repeating the same action is a no-op (no duplicate POST /scope/rules)
  const callsBeforeNoop = client.calls.length;
  const noop = await applySitemapScopeAction({
    scopeStore,
    node: { Name: "https://api.acme.test/v2/users/{int}" },
    status: "out",
  });
  assert.equal(client.calls.slice(callsBeforeNoop).some((c) => c.path === "/scope/rules"), false);
  assert.equal(noop.added, null);
  assert.equal(noop.deleted, null);
  assert.equal(noop.enabled, null);

  // 3. Re-enabling a disabled identical RE2 rule + Undo disables it again
  const enabledRes = await applySitemapScopeAction({
    scopeStore,
    node: { Name: "https://api.acme.test/v2/orders/{int}" },
    status: "out",
  });
  assert.equal(enabledRes.enabled.id, 5);
  assert.equal(enabledRes.added, null);
  await undoSitemapScopeResult({ scopeStore, result: enabledRes });
  assert.equal(get(scopeStore).rules.find((r) => r.id === 5).enabled, false);

  // 4. Placeholder include blocked by Built-in global exclude detects blockedBy via sample URL check
  const blocked = await applySitemapScopeAction({
    scopeStore,
    node: { Name: "https://analytics.google.com/events/{hash}" },
    status: "in",
  });
  assert.equal(blocked.inScope, false);
  assert.equal(blocked.blockedBy.ownerLabel, "Built-in");
  assert.equal(blocked.blockedBy.pattern.text, "*.analytics.google.com");

  // 5. Opposite project rule deleted when excluding an already-included placeholder path + Undo recreates it
  const incRes = await applySitemapScopeAction({
    scopeStore,
    node: { Name: "https://api.acme.test/v2/items/{uuid}" },
    status: "in",
  });
  assert.ok(incRes.added);
  const delRes = await applySitemapScopeAction({
    scopeStore,
    node: { Name: "https://api.acme.test/v2/items/{uuid}" },
    status: "out",
  });
  assert.equal(delRes.deleted.id, incRes.added.id);
  assert.equal(delRes.added, null);
  assert.equal(delRes.inScope, false);
  await undoSitemapScopeResult({ scopeStore, result: delRes });
  assert.equal(
    get(scopeStore).rules.some((r) => r.action === "include" && r.path.includes("[0-9a-fA-F]{8}-")),
    true,
  );
});

test("undoSitemapScopeResult reverses combined deleted + added mutations and preserves disabled state of a recreated rule", async () => {
  const { scopeStore } = createFakeScopeHarness({
    rules: [ruleBody({ id: 50, action: "include", host: "api\\.acme\\.test", enabled: true })],
    defaultPolicy: "out",
  });
  await scopeStore.load();

  // Simulate a PutURL result that deleted a disabled exclude rule and added a new include rule
  const added = get(scopeStore).rules.find((r) => r.id === 50);
  const deletedDisabled = {
    id: 49,
    action: "exclude",
    scheme: "",
    host: "api\\.acme\\.test",
    port: "",
    path: "",
    note: "old exclude",
    enabled: false,
    owner: "project",
  };
  await undoSitemapScopeResult({
    scopeStore,
    result: { added, enabled: null, deleted: deletedDisabled },
  });

  const rules = get(scopeStore).rules;
  assert.equal(rules.some((r) => r.id === 50), false);
  const recreated = rules.find((r) => r.action === "exclude" && r.note === "old exclude");
  assert.ok(recreated);
  assert.equal(recreated.enabled, false);
});

test("scopeWriteErrorText explains unsupported older Marasi services and delegates other errors", () => {
  assert.equal(
    scopeWriteErrorText({ name: "ServiceError", status: 404, code: "http_error" }),
    "this Marasi service does not support URL scope updates",
  );
  assert.equal(
    scopeWriteErrorText({ name: "ServiceError", status: 405, code: "http_error" }),
    "this Marasi service does not support URL scope updates",
  );
  assert.equal(
    scopeWriteErrorText({ name: "ServiceError", status: 403, code: "scope_rule_owner_forbids" }),
    "its owner doesn't allow it",
  );
});

test("sitemapDomainRuleDraft builds domain-and-subdomains drafts for domains and returns null for IPs or single-label hosts", () => {
  assert.deepEqual(sitemapDomainRuleDraft(parseSitemapNode("https://api.acme.test:8443"), "include"), {
    action: "include",
    scheme: "",
    host: "(.*\\.)?acme\\.test",
    port: "",
    path: "",
    note: "",
  });

  assert.deepEqual(sitemapDomainRuleDraft("https://acme.test", "exclude"), {
    action: "exclude",
    scheme: "",
    host: "(.*\\.)?acme\\.test",
    port: "",
    path: "",
    note: "",
  });

  assert.equal(sitemapDomainRuleDraft("http://127.0.0.1:8080", "include"), null);
  assert.equal(sitemapDomainRuleDraft("http://[::1]:8080", "exclude"), null);
  assert.equal(sitemapDomainRuleDraft("http://localhost:3000", "include"), null);
});

test("sitemapParentOrigin extracts the parent origin for path nodes including non-default ports and IPv6", () => {
  assert.equal(sitemapParentOrigin("https://api.acme.test/v2/users/{int}"), "https://api.acme.test");
  assert.equal(sitemapParentOrigin("https://auth.acme.test:8443/oauth/token"), "https://auth.acme.test:8443");
  assert.equal(sitemapParentOrigin("http://[::1]:8080/api/v1"), "http://[::1]:8080");
  assert.equal(sitemapParentOrigin({ Name: "https://api.acme.test" }), "https://api.acme.test");
});

test("sitemapCustomRuleMeta produces RuleModal meta with concrete sample URL and placeholder-translated RE2 draft", () => {
  const placeholderMeta = sitemapCustomRuleMeta({ Name: "https://api.acme.test:8443/v2/users/{int}" });
  assert.deepEqual(placeholderMeta, {
    rule: null,
    url: "https://api.acme.test:8443/v2/users/1",
    draft: {
      action: "include",
      scheme: "",
      host: "api\\.acme\\.test",
      port: "8443",
      path: "/v2/users/[0-9]+(/.*)?",
      note: "",
    },
  });

  // Passing the meta into RuleModal's initializer preserves the RE2 path and port instead of overwriting with urlPresets
  const initialized = initialRuleDraft(placeholderMeta);
  assert.equal(initialized.preset, null);
  assert.equal(initialized.draft.path, "/v2/users/[0-9]+(/.*)?");
  assert.equal(initialized.draft.port, "8443");

  const originMeta = sitemapCustomRuleMeta("https://api.acme.test");
  assert.deepEqual(originMeta, {
    rule: null,
    url: "https://api.acme.test",
    draft: {
      action: "include",
      scheme: "",
      host: "api\\.acme\\.test",
      port: "",
      path: "",
      note: "",
    },
  });
});

test("applySitemapDomainScopeAction creates, deduplicates, re-enables, removes opposite, detects blockedBy, and undoes domain wildcard rules", async () => {
  const builtinExclude = ruleBody({
    id: 4,
    action: "exclude",
    host: "(.*\\.)?analytics\\.google\\.com",
    owner: "global",
    owner_id: "g-builtin",
    builtin: true,
  });
  const disabledWildcard = ruleBody({
    id: 6,
    action: "exclude",
    host: "(.*\\.)?noisy\\.test",
    enabled: false,
  });
  const { client, scopeStore } = createFakeScopeHarness({
    rules: [builtinExclude, disabledWildcard],
    defaultPolicy: "out",
  });
  await scopeStore.load();

  // 1. Include *.acme.test creates project wildcard rule and Undo removes it
  const incRes = await applySitemapDomainScopeAction({
    scopeStore,
    node: { Name: "https://api.acme.test" },
    status: "in",
  });
  assert.deepEqual(
    client.calls.find((c) => c.path === "/scope/rules").body,
    {
      action: "include",
      scheme: "",
      host: "(.*\\.)?acme\\.test",
      port: "",
      path: "",
      note: "",
    },
  );
  assert.equal(incRes.inScope, true);
  assert.equal(incRes.blockedBy, null);
  assert.ok(incRes.added);

  // 2. Repeating the same wildcard action is a no-op
  const callsBeforeNoop = client.calls.length;
  const noopRes = await applySitemapDomainScopeAction({
    scopeStore,
    node: "https://api.acme.test",
    status: "in",
  });
  assert.equal(client.calls.slice(callsBeforeNoop).some((c) => c.path === "/scope/rules"), false);
  assert.equal(noopRes.added, null);
  assert.equal(noopRes.deleted, null);
  assert.equal(noopRes.enabled, null);

  // 3. Excluding *.acme.test deletes the opposite project wildcard include rule (and Undo restores it)
  const delRes = await applySitemapDomainScopeAction({
    scopeStore,
    node: "https://api.acme.test",
    status: "out",
  });
  assert.equal(delRes.deleted.id, incRes.added.id);
  assert.equal(delRes.added, null);
  assert.equal(delRes.inScope, false);
  await undoSitemapScopeResult({ scopeStore, result: delRes });
  assert.equal(
    get(scopeStore).rules.some((r) => r.action === "include" && r.host === "(.*\\.)?acme\\.test"),
    true,
  );

  // 4. Re-enabling a disabled wildcard rule + Undo disables it again
  const enRes = await applySitemapDomainScopeAction({
    scopeStore,
    node: "https://cdn.noisy.test",
    status: "out",
  });
  assert.equal(enRes.enabled.id, 6);
  assert.equal(enRes.added, null);
  await undoSitemapScopeResult({ scopeStore, result: enRes });
  assert.equal(get(scopeStore).rules.find((r) => r.id === 6).enabled, false);

  // 5. Wildcard include blocked by Built-in exclude detects blockedBy
  const blockedRes = await applySitemapDomainScopeAction({
    scopeStore,
    node: "https://sub.analytics.google.com",
    status: "in",
  });
  assert.equal(blockedRes.inScope, false);
  assert.equal(blockedRes.blockedBy.ownerLabel, "Built-in");
  assert.equal(blockedRes.blockedBy.pattern.text, "*.analytics.google.com");

  // 6. Rejects IP address nodes without a parent domain
  await assert.rejects(
    applySitemapDomainScopeAction({ scopeStore, node: "http://127.0.0.1:8080", status: "in" }),
    /parent domain/i,
  );
});

test("applySitemapGlobalExclude creates global rules via POST /scope/globals for origins, ports, and placeholder paths, and Undo deletes them", async () => {
  let nextGlobalId = 1;
  const globals = [];
  const client = fakeServiceClient({
    "GET /scope/globals": () => ({ items: globals }),
    "POST /scope/globals": (_q, body) => {
      const created = {
        id: `g-000${nextGlobalId++}`,
        scheme: "",
        host: "",
        port: "",
        path: "",
        note: "",
        enabled: true,
        builtin: false,
        ...body,
      };
      globals.push(created);
      return created;
    },
  });
  const origDel = client.del;
  client.del = async (path, query) => {
    const m = path.match(/^\/scope\/globals\/(.+)$/);
    if (m) {
      client.calls.push({ method: "DELETE", path, query, body: undefined });
      const idx = globals.findIndex((g) => g.id === m[1]);
      const [removed] = globals.splice(idx, 1);
      return removed;
    }
    return origDel(path, query);
  };

  const globalScopeStore = createGlobalScopeStore(createScopeApi(client));

  // Origin with explicit port
  const originCreated = await applySitemapGlobalExclude({
    globalScopeStore,
    node: { Name: "https://auth.acme.test:8443" },
  });
  assert.equal(originCreated.targetLabel, "auth.acme.test:8443");
  assert.equal(originCreated.rule.id, "g-0001");
  assert.deepEqual(client.calls.at(-1), {
    method: "POST",
    path: "/scope/globals",
    query: undefined,
    body: {
      action: "exclude",
      scheme: "",
      host: "auth\\.acme\\.test",
      port: "8443",
      path: "",
      note: "",
    },
  });
  assert.equal(get(globalScopeStore).rules.some((r) => r.id === "g-0001"), true);

  // Placeholder path node translates to RE2 path pattern
  const pathCreated = await applySitemapGlobalExclude({
    globalScopeStore,
    node: "https://api.acme.test/v2/users/{int}",
  });
  assert.equal(pathCreated.targetLabel, "api.acme.test/v2/users/{int}");
  assert.equal(pathCreated.rule.id, "g-0002");
  assert.deepEqual(client.calls.at(-1).body, {
    action: "exclude",
    scheme: "",
    host: "api\\.acme\\.test",
    port: "",
    path: "/v2/users/[0-9]+(/.*)?",
    note: "",
  });

  // Undo deletes the created global rule
  await undoSitemapGlobalExclude({ globalScopeStore, rule: pathCreated.rule });
  assert.deepEqual(client.calls.at(-1), {
    method: "DELETE",
    path: "/scope/globals/g-0002",
    query: undefined,
    body: undefined,
  });
  assert.equal(get(globalScopeStore).rules.some((r) => r.id === "g-0002"), false);
  assert.equal(get(globalScopeStore).rules.some((r) => r.id === "g-0001"), true);
});

test("formatGlobalExcludeToast offers Undo when Scope is on and Turn scope on when Scope is off", () => {
  assert.deepEqual(
    formatGlobalExcludeToast({ targetLabel: "tracker.test", scopeEnabled: true }),
    {
      kind: "neutral",
      message: "Excluded tracker.test in all projects",
      action: { label: "Undo", type: "undo" },
    },
  );

  assert.deepEqual(
    formatGlobalExcludeToast({ targetLabel: "tracker.test/v1", scopeEnabled: false }),
    {
      kind: "neutral",
      message: "Excluded tracker.test/v1 globally · scope is off",
      action: { label: "Turn scope on", type: "enable-scope" },
    },
  );
});

test("applyProjectRuleDraft aborts subsequent steps as superseded when the connection switches mid-action", async () => {
  const existingOpposite = ruleBody({
    id: 12,
    action: "exclude",
    host: "api\\.acme\\.test",
    path: "/v2/users/[0-9]+(/.*)?",
  });
  const { client, scopeStore } = createFakeScopeHarness({
    rules: [existingOpposite],
    defaultPolicy: "out",
  });

  let live = true;
  client.bind = () => ({ live: () => live });
  await scopeStore.load();
  client.calls.length = 0;

  // Switch connection while the first step (DELETE opposite rule) completes
  const origDel = client.del;
  client.del = async (...args) => {
    const res = await origDel(...args);
    live = false;
    return res;
  };

  await assert.rejects(
    applySitemapScopeAction({
      scopeStore,
      node: "https://api.acme.test/v2/users/{int}",
      status: "in",
    }),
    { code: "superseded" },
  );
  assert.deepEqual(
    client.calls.map((c) => `${c.method} ${c.path}`),
    ["DELETE /scope/rules/12"],
    "no follow-up check or saveRule went to the new connection",
  );

  // Switch connection during saveRule on a domain wildcard action: follow-up check must not run
  live = true;
  client.calls.length = 0;
  const origPost = client.post;
  client.post = async (path, ...rest) => {
    const res = await origPost(path, ...rest);
    if (path === "/scope/rules") live = false;
    return res;
  };

  await assert.rejects(
    applySitemapDomainScopeAction({
      scopeStore,
      node: "https://api.acme.test",
      status: "in",
    }),
    { code: "superseded" },
  );
  assert.deepEqual(
    client.calls.map((c) => `${c.method} ${c.path}`),
    ["POST /scope/rules"],
    "no follow-up check went to the new connection",
  );
});

test("undoSitemapScopeResult aborts subsequent steps as superseded when the connection switches mid-action", async () => {
  const { client, scopeStore } = createFakeScopeHarness({
    rules: [
      ruleBody({ id: 50, action: "include", host: "api\\.acme\\.test", enabled: true }),
      ruleBody({ id: 51, action: "include", host: "other\\.acme\\.test", enabled: true }),
    ],
    defaultPolicy: "out",
  });

  let live = true;
  client.bind = () => ({ live: () => live });
  await scopeStore.load();
  const added = get(scopeStore).rules.find((r) => r.id === 50);
  const enabled = get(scopeStore).rules.find((r) => r.id === 51);
  const deletedDisabled = {
    id: 49,
    action: "exclude",
    scheme: "",
    host: "api\\.acme\\.test",
    port: "",
    path: "",
    note: "old exclude",
    enabled: false,
    owner: "project",
  };

  // 1. Switch connection during DELETE of added rule: setRuleEnabled and saveRule must not run
  client.calls.length = 0;
  const origDel = client.del;
  client.del = async (...args) => {
    const res = await origDel(...args);
    live = false;
    return res;
  };

  await assert.rejects(
    undoSitemapScopeResult({
      scopeStore,
      result: { added, enabled, deleted: deletedDisabled },
    }),
    { code: "superseded" },
  );
  assert.deepEqual(
    client.calls.map((c) => `${c.method} ${c.path}`),
    ["DELETE /scope/rules/50"],
    "neither disable nor recreate went to the new connection",
  );

  // 2. Switch connection during recreate of a disabled deleted rule: follow-up disable must not run
  live = true;
  client.calls.length = 0;
  const origPost = client.post;
  client.post = async (path, ...rest) => {
    const res = await origPost(path, ...rest);
    if (path === "/scope/rules") live = false;
    return res;
  };

  await assert.rejects(
    undoSitemapScopeResult({
      scopeStore,
      result: { added: null, enabled: null, deleted: deletedDisabled },
    }),
    { code: "superseded" },
  );
  assert.deepEqual(
    client.calls.map((c) => `${c.method} ${c.path}`),
    ["POST /scope/rules"],
    "no follow-up setRuleEnabled(false) went to the new connection",
  );
});

test("createScopeMatcher evaluates excludes before includes, respects ports and placeholders, and ignores unmatched policy", () => {
  const hostInclude = ruleBody({ id: 2, action: "include", host: "(.*\\.)?google\\.com" });
  const pathInclude = ruleBody({
    id: 3,
    action: "include",
    host: "api\\.acme\\.test",
    port: "8443",
    path: "/v2/users/[0-9]+(/.*)?",
  });
  const analyticsExclude = ruleBody({ id: 1, action: "exclude", host: "analytics\\.google\\.com" });
  const disabledInclude = ruleBody({ id: 4, action: "include", host: "disabled\\.test", enabled: false });

  const scopeState = {
    enabled: true,
    defaultPolicy: "in",
    rules: [hostInclude, pathInclude, analyticsExclude, disabledInclude],
  };
  const matcher = createScopeMatcher(scopeState);
  assert.equal(matcher.hasUnsupportedRules, false);

  // Explicit include matches regardless of defaultPolicy: "in"
  assert.equal(matcher.matchNode("https://www.google.com").decision, "include");
  assert.equal(matcher.matchNode("https://www.google.com/search").decision, "include");
  assert.equal(matchesIncludeRule("https://www.google.com", scopeState), true);

  // Exclude takes precedence over wildcard include
  assert.equal(matcher.matchNode("https://analytics.google.com").decision, "exclude");
  assert.equal(matchesIncludeRule("https://analytics.google.com", scopeState), false);

  // Unmatched hosts are NOT matched by include rules even when defaultPolicy is "in"
  assert.equal(matcher.matchNode("https://www.linkedin.com").decision, "unmatched");
  assert.equal(matchesIncludeRule("https://www.linkedin.com", scopeState), false);

  // Disabled include rule does not match
  assert.equal(matcher.matchNode("https://disabled.test").decision, "unmatched");
  assert.equal(matchesIncludeRule("https://disabled.test", scopeState), false);

  // Placeholder path rule matches sample URL and marks ancestor branches as having included descendants
  assert.equal(matcher.matchNode("https://api.acme.test:8443").decision, "unmatched");
  assert.equal(matcher.hasIncludedDescendant({ Name: "https://api.acme.test:8443", HasChildren: true }), true);
  assert.equal(matcher.hasIncludedDescendant({ Name: "https://api.acme.test:8443/v2", HasChildren: true }), true);
  assert.equal(matcher.hasIncludedDescendant({ Name: "https://api.acme.test:8443/v2/users", HasChildren: true }), true);
  assert.equal(matcher.matchNode("https://api.acme.test:8443/v2/users/{int}").decision, "include");
  assert.equal(matcher.matchNode("https://api.acme.test/v2/users/{int}").decision, "unmatched");

  // Works identically when scope is off (still evaluates rules)
  const offMatcher = createScopeMatcher({ ...scopeState, enabled: false });
  assert.equal(offMatcher.matchesIncludeRule("https://www.google.com"), true);
  assert.equal(offMatcher.matchesIncludeRule("https://www.linkedin.com"), false);
  assert.equal(offMatcher.hasIncludedDescendant({ Name: "https://api.acme.test:8443", HasChildren: true }), true);

  // Leading RE2 flags (?i) compile cleanly; Go-only RE2 flags like (?U) set hasUnsupportedRules
  const ciMatcher = createScopeMatcher({
    enabled: true,
    defaultPolicy: "out",
    rules: [ruleBody({ id: 10, action: "include", host: "(?i)API\\.ACME\\.TEST" })],
  });
  assert.equal(ciMatcher.hasUnsupportedRules, false);
  assert.equal(ciMatcher.matchesIncludeRule("https://api.acme.test"), true);

  const unsupportedMatcher = createScopeMatcher({
    enabled: true,
    defaultPolicy: "out",
    rules: [ruleBody({ id: 11, action: "include", host: "(?U)api.*\\.acme\\.test" })],
  });
  assert.equal(unsupportedMatcher.hasUnsupportedRules, true);
});

test("sitemap rules decode percent-escapes to match Marasi's decoded URL.Path", () => {
  const draft = sitemapRuleDraft("https://a.test/my%20files/{int}", "exclude");
  assert.equal(draft.path, "/my files/[0-9]+(/.*)?");
  assert.equal(new RegExp(`^(?:${draft.path})$`).test("/my files/42"), true);

  const literalBrace = sitemapRuleDraft("https://a.test/api/%7Bid%7D/doc", "exclude");
  assert.equal(literalBrace.path, "/api/\\{id\\}/doc(/.*)?");
  assert.equal(new RegExp(`^(?:${literalBrace.path})$`).test("/api/{id}/doc"), true);

  const matcher = createScopeMatcher({
    enabled: true,
    defaultPolicy: "in",
    rules: [ruleBody({ id: 20, action: "exclude", host: draft.host, path: draft.path })],
  });
  assert.equal(matcher.matchNode("https://a.test/my%20files/{int}").decision, "exclude");
});
