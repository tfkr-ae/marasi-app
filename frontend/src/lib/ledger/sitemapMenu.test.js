import { test } from "node:test";
import assert from "node:assert/strict";
import { filterMenu } from "./rowMenu.js";
import {
  availableScopeActions,
  formatScopeVerdict,
  parseSitemapNode,
  sampleUrlForNode,
  sitemapMenuItems,
} from "./sitemapMenu.js";

test("parseSitemapNode parses origin, path, non-default port, IPv4, IPv6, and localhost nodes", () => {
  assert.deepEqual(parseSitemapNode("https://api.acme.test"), {
    name: "https://api.acme.test",
    scheme: "https",
    authority: "api.acme.test",
    host: "api.acme.test",
    port: "",
    path: "",
    isOrigin: true,
    isIP: false,
    parentDomain: "acme.test",
    hasPlaceholders: false,
    sampleUrl: "https://api.acme.test",
  });

  assert.deepEqual(parseSitemapNode("https://api.acme.test:8443/v2/users/{int}"), {
    name: "https://api.acme.test:8443/v2/users/{int}",
    scheme: "https",
    authority: "api.acme.test:8443",
    host: "api.acme.test",
    port: "8443",
    path: "/v2/users/{int}",
    isOrigin: false,
    isIP: false,
    parentDomain: "acme.test",
    hasPlaceholders: true,
    sampleUrl: "https://api.acme.test:8443/v2/users/1",
  });

  const apex = parseSitemapNode("https://acme.test");
  assert.equal(apex.parentDomain, "acme.test");
  assert.equal(apex.isIP, false);

  const local = parseSitemapNode("http://localhost:3000/health");
  assert.equal(local.host, "localhost");
  assert.equal(local.port, "3000");
  assert.equal(local.authority, "localhost:3000");
  assert.equal(local.parentDomain, null);
  assert.equal(local.isIP, false);

  const ipv4 = parseSitemapNode("http://127.0.0.1:8080/api");
  assert.equal(ipv4.host, "127.0.0.1");
  assert.equal(ipv4.port, "8080");
  assert.equal(ipv4.authority, "127.0.0.1:8080");
  assert.equal(ipv4.isIP, true);
  assert.equal(ipv4.parentDomain, null);

  const ipv6 = parseSitemapNode("http://[::1]:8080/api");
  assert.equal(ipv6.host, "::1");
  assert.equal(ipv6.port, "8080");
  assert.equal(ipv6.authority, "[::1]:8080");
  assert.equal(ipv6.isIP, true);
  assert.equal(ipv6.parentDomain, null);

  const ipv6NoPort = parseSitemapNode("http://[::1]");
  assert.equal(ipv6NoPort.host, "::1");
  assert.equal(ipv6NoPort.port, "");
  assert.equal(ipv6NoPort.authority, "[::1]");
  assert.equal(ipv6NoPort.isOrigin, true);
  assert.equal(ipv6NoPort.isIP, true);
});

test("sampleUrlForNode substitutes {int}, {uuid}, and {hash} placeholders", () => {
  assert.equal(
    sampleUrlForNode("https://api.acme.test/users/{int}/sessions/{uuid}/files/{hash}"),
    "https://api.acme.test/users/1/sessions/00000000-0000-4000-8000-000000000000/files/deadbeefdeadbeefdeadbeefdeadbeef",
  );
  assert.equal(sampleUrlForNode("https://api.acme.test/v2/items"), "https://api.acme.test/v2/items");
});

const node = (Name, { Pairs = 10, HasChildren = false, InScope = true } = {}) => ({
  Name,
  Pairs,
  HasChildren,
  InScope,
});

const idsOf = (items) => items.map((item) => (item === "sep" ? "sep" : item.id ?? `heading:${item.heading}`));

test("sitemapMenuItems prepends target-labelled Scope heading, Include/Exclude, and More scope ahead of Query items", () => {
  const origin = node("https://api.acme.test:8443", { HasChildren: false });
  const originItems = sitemapMenuItems({ node: origin, open: false, activeNode: null, queryText: "" });
  assert.deepEqual(idsOf(originItems).slice(0, 5), [
    "heading:Scope · api.acme.test:8443",
    "scope-include",
    "scope-exclude",
    "scope-more",
    "sep",
  ]);
  assert.equal(originItems[1].label, "Include in scope");
  assert.equal(originItems[1].icon, "shield-plus");
  assert.deepEqual(originItems[1].action, { type: "scope-put", node: origin.Name, status: "in" });
  assert.equal(originItems[2].label, "Exclude from scope");
  assert.equal(originItems[2].icon, "shield-minus");
  assert.equal(originItems[2].danger, true);
  assert.deepEqual(originItems[2].action, { type: "scope-put", node: origin.Name, status: "out" });
  assert.equal(originItems[3].label, "More scope");
  assert.equal(originItems[3].icon, "compass");

  const pathNode = node("https://api.acme.test/v2/users/{int}", { HasChildren: false });
  const pathItems = sitemapMenuItems({ node: pathNode, open: false, activeNode: null, queryText: "" });
  assert.equal(pathItems[0].heading, "Scope · /v2/users/{int}/**");
  assert.deepEqual(pathItems[1].action, { type: "scope-put", node: pathNode.Name, status: "in" });
  assert.deepEqual(pathItems[2].action, { type: "scope-put", node: pathNode.Name, status: "out" });
});

test("sitemapMenuItems builds More scope submenu for domain origins, IP/localhost origins, and path nodes", () => {
  // 1. Domain origin: includes *.parentDomain wildcard actions, global exclude, Custom rule…, Check in Compass
  const domainOrigin = node("https://api.acme.test:8443");
  const domainMore = sitemapMenuItems({ node: domainOrigin }).find((i) => i.id === "scope-more").sub;
  assert.deepEqual(idsOf(domainMore), [
    "scope-domain-include",
    "scope-domain-exclude",
    "sep",
    "scope-global-exclude",
    "sep",
    "scope-custom",
    "scope-check-compass",
  ]);
  assert.equal(domainMore[0].label, "Include *.acme.test");
  assert.deepEqual(domainMore[0].action, { type: "scope-domain", node: domainOrigin.Name, status: "in" });
  assert.equal(domainMore[1].label, "Exclude *.acme.test");
  assert.equal(domainMore[1].danger, true);
  assert.deepEqual(domainMore[1].action, { type: "scope-domain", node: domainOrigin.Name, status: "out" });
  assert.equal(domainMore[3].label, "Exclude in all projects");
  assert.equal(domainMore[3].danger, true);
  assert.deepEqual(domainMore[3].action, { type: "scope-global-exclude", node: domainOrigin.Name });
  assert.equal(domainMore[5].label, "Custom rule…");
  assert.deepEqual(domainMore[5].action, { type: "scope-custom", node: domainOrigin.Name });
  assert.equal(domainMore[6].label, "Check in Compass");
  assert.deepEqual(domainMore[6].action, { type: "scope-check-compass", node: domainOrigin.Name });

  // 2. IPv4, IPv6, and localhost origins omit domain wildcard actions (no leading separator)
  for (const name of ["http://127.0.0.1:8080", "http://[::1]:8080", "http://localhost:3000"]) {
    const more = sitemapMenuItems({ node: node(name) }).find((i) => i.id === "scope-more").sub;
    assert.deepEqual(idsOf(more), ["scope-global-exclude", "sep", "scope-custom", "scope-check-compass"], name);
  }

  // 3. Path node omits domain wildcard actions and includes parent-host section with authority heading
  const pathNode = node("https://api.acme.test:8443/v2/users/{int}");
  const pathMore = sitemapMenuItems({ node: pathNode }).find((i) => i.id === "scope-more").sub;
  assert.deepEqual(idsOf(pathMore), [
    "heading:api.acme.test:8443",
    "scope-host-include",
    "scope-host-exclude",
    "sep",
    "scope-global-exclude",
    "sep",
    "scope-custom",
    "scope-check-compass",
  ]);
  assert.equal(pathMore[1].label, "Include host");
  assert.deepEqual(pathMore[1].action, { type: "scope-host", node: pathNode.Name, status: "in" });
  assert.equal(pathMore[2].label, "Exclude host");
  assert.equal(pathMore[2].danger, true);
  assert.deepEqual(pathMore[2].action, { type: "scope-host", node: pathNode.Name, status: "out" });

  // 4. Type-to-filter reaches More scope items through RowMenu's filterMenu
  const compassMatches = filterMenu(sitemapMenuItems({ node: domainOrigin }), "compass");
  assert.deepEqual(compassMatches.map((i) => i.id), ["scope-check-compass"]);
  const wildcardMatches = filterMenu(sitemapMenuItems({ node: domainOrigin }), "*.acme.test");
  assert.deepEqual(wildcardMatches.map((i) => i.id), ["scope-domain-include", "scope-domain-exclude"]);
});

test("sitemapMenuItems enforces mutually exclusive Query actions across neutral, active, and hidden states", () => {
  const n = node("https://api.acme.test/v2", { HasChildren: false });
  const scopePrefix = ["heading:Scope · /v2/**", "scope-include", "scope-exclude", "scope-more", "sep"];

  // Neutral: both Filter to this node and Hide from query
  const neutral = sitemapMenuItems({ node: n, open: false, activeNode: null, queryText: "" });
  assert.deepEqual(idsOf(neutral), [...scopePrefix, "query-filter", "query-hide", "sep", "copy"]);
  assert.equal(neutral.find((i) => i.id === "query-filter").label, "Filter to this node");
  assert.deepEqual(neutral.find((i) => i.id === "query-filter").action, { type: "query-choose", node: n.Name });
  assert.equal(neutral.find((i) => i.id === "query-hide").label, "Hide from query");
  assert.deepEqual(neutral.find((i) => i.id === "query-hide").action, { type: "query-exclude", node: n.Name });

  // Actively filtered: ONLY Clear node filter
  const active = sitemapMenuItems({
    node: n,
    open: false,
    activeNode: n.Name,
    queryText: `sitemap = "${n.Name}"`,
  });
  assert.deepEqual(idsOf(active), [...scopePrefix, "query-clear", "sep", "copy"]);
  assert.equal(active.find((i) => i.id === "query-clear").label, "Clear node filter");
  assert.deepEqual(active.find((i) => i.id === "query-clear").action, { type: "query-choose", node: n.Name });

  // Hidden from query: ONLY Show in query
  const hidden = sitemapMenuItems({
    node: n,
    open: false,
    activeNode: null,
    queryText: `sitemap != "${n.Name}"`,
  });
  assert.deepEqual(idsOf(hidden), [...scopePrefix, "query-show", "sep", "copy"]);
  assert.equal(hidden.find((i) => i.id === "query-show").label, "Show in query");
  assert.deepEqual(hidden.find((i) => i.id === "query-show").action, { type: "query-exclude", node: n.Name });
});

test("sitemapMenuItems builds Copy submenu for origin vs path nodes and omits Tree actions on leaves", () => {
  const origin = node("https://api.acme.test:8443", { HasChildren: false });
  const originItems = sitemapMenuItems({ node: origin, open: false, activeNode: null, queryText: "" });
  const originCopy = originItems.find((i) => i.id === "copy");
  assert.deepEqual(idsOf(originCopy.sub), ["copy-url", "copy-host", "copy-query-term"]);
  assert.equal(originCopy.sub[0].action.text, "https://api.acme.test:8443");
  assert.equal(originCopy.sub[1].label, "Host (api.acme.test:8443)");
  assert.equal(originCopy.sub[1].action.text, "api.acme.test:8443");
  assert.equal(originCopy.sub[2].action.text, 'sitemap = "https://api.acme.test:8443"');

  const pathNode = node("https://api.acme.test:8443/v2/users/{int}", { HasChildren: false });
  const pathItems = sitemapMenuItems({ node: pathNode, open: false, activeNode: null, queryText: "" });
  const pathCopy = pathItems.find((i) => i.id === "copy");
  assert.deepEqual(idsOf(pathCopy.sub), ["copy-url", "copy-host", "copy-path", "copy-query-term"]);
  assert.equal(pathCopy.sub[2].label, "Path (/v2/users/{int})");
  assert.equal(pathCopy.sub[2].action.text, "/v2/users/{int}");
});

test("sitemapMenuItems includes Expand/Collapse and Expand all below on branch nodes and supports type-to-filter", () => {
  const branch = node("https://api.acme.test/v2", { HasChildren: true });
  const scopePrefix = ["heading:Scope · /v2/**", "scope-include", "scope-exclude", "scope-more", "sep"];

  const closedItems = sitemapMenuItems({ node: branch, open: false, activeNode: null, queryText: "" });
  assert.deepEqual(idsOf(closedItems), [
    ...scopePrefix,
    "query-filter",
    "query-hide",
    "sep",
    "copy",
    "tree-toggle",
    "tree-expand-subtree",
  ]);
  assert.equal(closedItems.find((i) => i.id === "tree-toggle").label, "Expand");
  assert.deepEqual(closedItems.find((i) => i.id === "tree-toggle").action, { type: "tree-toggle", node: branch.Name });
  assert.equal(closedItems.find((i) => i.id === "tree-expand-subtree").label, "Expand all below");
  assert.deepEqual(closedItems.find((i) => i.id === "tree-expand-subtree").action, {
    type: "tree-expand-subtree",
    node: branch.Name,
  });

  const openItems = sitemapMenuItems({ node: branch, open: true, activeNode: null, queryText: "" });
  assert.equal(openItems.find((i) => i.id === "tree-toggle").label, "Collapse");

  // Type-to-filter reaches nested Copy items through RowMenu's filterMenu.
  const filtered = filterMenu(closedItems, "query term");
  assert.deepEqual(filtered.map((i) => i.id), ["copy-query-term"]);
});

test("formatScopeVerdict formats scope-off, loading fallback, deciding rules, and unmatched policy", () => {
  assert.deepEqual(
    formatScopeVerdict({ scopeEnabled: false, inScope: true, defaultPolicy: "out", checkResult: null }),
    { status: "off", text: "Scope is off · everything is captured" },
  );

  // Loading fallback (checkResult is null)
  assert.deepEqual(
    formatScopeVerdict({ scopeEnabled: true, inScope: true, defaultPolicy: "out", checkResult: null }),
    { status: "in", text: "In scope" },
  );
  assert.deepEqual(
    formatScopeVerdict({ scopeEnabled: true, inScope: false, defaultPolicy: "in", checkResult: null }),
    { status: "excluded", text: "Excluded from scope" },
  );
  assert.deepEqual(
    formatScopeVerdict({ scopeEnabled: true, inScope: false, defaultPolicy: "out", checkResult: null }),
    { status: "out", text: "Out of scope" },
  );

  // Live deciding rule: Project include
  assert.deepEqual(
    formatScopeVerdict({
      scopeEnabled: true,
      inScope: true,
      defaultPolicy: "out",
      checkResult: {
        inScope: true,
        scopeEnabled: true,
        rule: { action: "include", ownerLabel: "Project", pattern: { text: "*.acme.test" } },
      },
    }),
    { status: "in", text: "Included · Project: *.acme.test" },
  );

  // Live deciding rule: Built-in exclude
  assert.deepEqual(
    formatScopeVerdict({
      scopeEnabled: true,
      inScope: false,
      defaultPolicy: "in",
      checkResult: {
        inScope: false,
        scopeEnabled: true,
        rule: { action: "exclude", ownerLabel: "Built-in", pattern: { text: "*.analytics.google.com" } },
      },
    }),
    { status: "excluded", text: "Excluded · Built-in: *.analytics.google.com" },
  );

  // Live deciding rule: extension name
  assert.deepEqual(
    formatScopeVerdict({
      scopeEnabled: true,
      inScope: false,
      defaultPolicy: "out",
      checkResult: {
        inScope: false,
        scopeEnabled: true,
        rule: { action: "exclude", ownerLabel: "probe", pattern: { text: "tracker.test" } },
      },
    }),
    { status: "excluded", text: "Excluded · probe: tracker.test" },
  );

  // Live checkResult with no rule (Unmatched policy)
  assert.deepEqual(
    formatScopeVerdict({
      scopeEnabled: true,
      inScope: false,
      defaultPolicy: "out",
      checkResult: { inScope: false, scopeEnabled: true, rule: null },
    }),
    { status: "out", text: "Out of scope · Unmatched policy" },
  );
  assert.deepEqual(
    formatScopeVerdict({
      scopeEnabled: true,
      inScope: true,
      defaultPolicy: "in",
      checkResult: { inScope: true, scopeEnabled: true, rule: null },
    }),
    { status: "in", text: "In scope · Unmatched policy" },
  );
});

test("availableScopeActions and sitemapMenuItems hide redundant Include/Exclude actions based on node scope state", () => {
  const origin = node("https://www.google.com", { HasChildren: true });

  // Already included by rule (whether defaultPolicy is "in" or "out"): only Exclude from scope
  assert.deepEqual(
    availableScopeActions({ scopeEnabled: true, defaultPolicy: "in", decision: "include", inScope: true }),
    { include: false, exclude: true },
  );
  assert.deepEqual(
    availableScopeActions({ scopeEnabled: true, defaultPolicy: "out", decision: "include", inScope: true }),
    { include: false, exclude: true },
  );
  const includedItems = sitemapMenuItems({
    node: origin,
    scope: { scopeEnabled: true, defaultPolicy: "in", decision: "include", inScope: true },
  });
  assert.deepEqual(idsOf(includedItems).slice(0, 4), [
    "heading:Scope · www.google.com",
    "scope-exclude",
    "scope-more",
    "sep",
  ]);

  // Already excluded by rule: only Include in scope
  assert.deepEqual(
    availableScopeActions({ scopeEnabled: true, defaultPolicy: "in", decision: "exclude", inScope: false }),
    { include: true, exclude: false },
  );
  const excludedItems = sitemapMenuItems({
    node: origin,
    scope: { scopeEnabled: true, defaultPolicy: "in", decision: "exclude", inScope: false },
  });
  assert.deepEqual(idsOf(excludedItems).slice(0, 4), [
    "heading:Scope · www.google.com",
    "scope-include",
    "scope-more",
    "sep",
  ]);

  // Unmatched under defaultPolicy "out" (not partial): already out of scope -> only Include in scope
  assert.deepEqual(
    availableScopeActions({
      scopeEnabled: true,
      defaultPolicy: "out",
      decision: "unmatched",
      inScope: false,
      partialInScope: false,
    }),
    { include: true, exclude: false },
  );

  // Unmatched under defaultPolicy "out" with partial in-scope descendants: both actions remain available
  assert.deepEqual(
    availableScopeActions({
      scopeEnabled: true,
      defaultPolicy: "out",
      decision: "unmatched",
      inScope: false,
      partialInScope: true,
    }),
    { include: true, exclude: true },
  );

  // Unmatched under defaultPolicy "in": both Include (add explicit rule) and Exclude remain available
  assert.deepEqual(
    availableScopeActions({ scopeEnabled: true, defaultPolicy: "in", decision: "unmatched", inScope: true }),
    { include: true, exclude: true },
  );

  // Scope off: both actions remain available
  assert.deepEqual(
    availableScopeActions({ scopeEnabled: false, defaultPolicy: "out", decision: "include", inScope: true }),
    { include: true, exclude: true },
  );
});
