import { test } from "node:test";
import assert from "node:assert/strict";
import { get, writable } from "svelte/store";
import { fakeServiceClient } from "../../stores/fakeServiceClient.js";
import { createScopeApi } from "../../stores/scopeApi.js";
import { createScopeStore } from "../../stores/createScopeStore.js";
import {
  applySitemapScopeAction,
  formatScopeMutationToast,
  scopeWriteErrorText,
  sitemapPathToPattern,
  sitemapRuleDraft,
  sitemapTargetLabel,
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
      message: "Still out of scope — blocked by Built-in: *.analytics.google.com",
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
      message: "Excluded api.acme.test — Scope is off",
      action: { label: "Turn scope on", type: "enable-scope" },
    },
  );

  // Includes idle (status "in" + defaultPolicy "in" + added/enabled)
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
      message: "Included api.acme.test — Unmatched requests are already in scope",
      action: { label: "Make unmatched out of scope", type: "set-policy-out" },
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
    { kind: "neutral", message: "Rule already exists for api.acme.test", action: null },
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
      message: "Rule already exists for api.acme.test — Scope is off",
      action: { label: "Turn scope on", type: "enable-scope" },
    },
  );

  // No-op when status "in" and defaultPolicy "in" offers Make unmatched out of scope
  assert.deepEqual(
    formatScopeMutationToast({
      targetLabel: "api.acme.test",
      status: "in",
      result: { added: null, deleted: null, enabled: null, blockedBy: null },
      scopeEnabled: true,
      defaultPolicy: "in",
    }),
    {
      kind: "neutral",
      message: "Rule already exists for api.acme.test — Unmatched requests are already in scope",
      action: { label: "Make unmatched out of scope", type: "set-policy-out" },
    },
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
