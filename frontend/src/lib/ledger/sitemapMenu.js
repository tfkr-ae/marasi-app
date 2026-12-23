// The Sitemap's right-click context menu as pure data: node URL parsing,
// placeholder sample URL generation, RowMenu item construction, and live
// scope verdict formatting for the menu header.
//
// Plain module: no Svelte component dependencies.
import { isIPHost, parentDomainOf, readableRule } from "../compass/scopeRules.js";
import { activeSitemapNode, isSitemapExcluded, sitemapTerm } from "./sitemap.js";

const PLACEHOLDER_RE = /\{(int|uuid|hash)\}/g;

const PLACEHOLDER_SAMPLES = {
  int: "1",
  uuid: "00000000-0000-4000-8000-000000000000",
  hash: "deadbeefdeadbeefdeadbeefdeadbeef",
};

/**
 * Replaces collapsed Sitemap placeholders (`{int}`, `{uuid}`, `{hash}`) with
 * representative concrete values so `POST /scope/check` evaluates them as live
 * traffic.
 */
export function sampleUrlForNode(nodeName) {
  return String(nodeName ?? "").replace(PLACEHOLDER_RE, (_, kind) => PLACEHOLDER_SAMPLES[kind]);
}

/**
 * Parses a canonical Sitemap node name (e.g. `https://api.acme.test` or
 * `https://api.acme.test:8443/v2/users/{int}`) into its URL parts, host
 * metadata, placeholder flag, and sample URL.
 */
export function parseSitemapNode(nodeName) {
  const name = String(nodeName ?? "");
  const sampleUrl = sampleUrlForNode(name);
  const match = name.match(/^([a-z][a-z0-9+.-]*):\/\/([^/]+)(\/.*)?$/i);
  if (!match) {
    const host = name.toLowerCase();
    return {
      name,
      scheme: "https",
      authority: host,
      host,
      port: "",
      path: "",
      isOrigin: true,
      isIP: isIPHost(host),
      parentDomain: null,
      hasPlaceholders: false,
      sampleUrl,
    };
  }

  const scheme = match[1].toLowerCase();
  const authority = match[2].toLowerCase();
  const rawPath = match[3] || "";
  const isOrigin = !rawPath || rawPath === "/";
  const path = isOrigin ? "" : rawPath;

  let host;
  let port = "";
  const bracketed = authority.match(/^\[([^\]]+)\](?::(\d+))?$/);
  if (bracketed) {
    host = bracketed[1];
    port = bracketed[2] ?? "";
  } else {
    const portMatch = authority.match(/:(\d+)$/);
    port = portMatch ? portMatch[1] : "";
    host = portMatch ? authority.slice(0, -portMatch[0].length) : authority;
  }

  const isIP = isIPHost(host);
  const parentDomain = parentDomainOf(host);

  return {
    name,
    scheme,
    authority,
    host,
    port,
    path,
    isOrigin,
    isIP,
    parentDomain,
    hasPlaceholders: /\{(int|uuid|hash)\}/.test(path),
    sampleUrl,
  };
}

/**
 * Decides which primary scope actions (`include`, `exclude`) are offered for a
 * Sitemap node in its context menu:
 * - Scope off (`scopeEnabled === false`): both remain available so rules can be
 *   edited before turning scope on.
 * - Explicitly included (`decision === "include"`): omit `Include in scope`
 *   (already included).
 * - Already out of scope (`decision === "exclude"`, or unmatched under
 *   `defaultPolicy === "out"`): omit `Exclude from scope` unless the node is
 *   partially in scope (`partialInScope`), where both host/branch-wide actions
 *   remain meaningful.
 * - Unmatched under `defaultPolicy === "in"`: keep both so the user can add an
 *   explicit include rule or exclude the node.
 */
export function availableScopeActions({
  scopeEnabled = true,
  defaultPolicy = "out",
  decision = null,
  inScope = true,
  partialInScope = false,
} = {}) {
  if (!scopeEnabled) return { include: true, exclude: true };
  if (decision === "include") return { include: false, exclude: true };
  if (decision === "exclude") return { include: true, exclude: false };
  if (decision === "unmatched") {
    if (defaultPolicy === "in") return { include: true, exclude: true };
    return { include: true, exclude: Boolean(partialInScope) };
  }
  if (inScope) return { include: defaultPolicy === "in", exclude: true };
  return { include: true, exclude: Boolean(partialInScope) };
}

/**
 * Builds `RowMenu`-compatible items for a Sitemap node:
 *   - Scope section (`Scope · <authority>` on origins, `Scope · <path>/**` on paths)
 *     with the applicable `Include in scope` / `Exclude from scope` action(s)
 *     (filtered by `scope` when supplied) and `More scope` submenu (domain
 *     wildcards on non-IP domain origins, parent host on path nodes, global
 *     exclude, `Custom rule…`, and `Check in Compass`)
 *   - mutually exclusive Query actions (neutral, actively filtered, or hidden)
 *   - `Copy` submenu (`URL`, `Host`, `Path` on path nodes, `Query term`)
 *   - Tree actions (`Expand` / `Collapse`, `Expand all below`) when `node.HasChildren`
 */
export function sitemapMenuItems({ node, open = false, activeNode = undefined, queryText = "", scope = null }) {
  if (!node?.Name) return [];
  const name = node.Name;
  const parsed = parseSitemapNode(name);
  const resolvedActive = activeNode === undefined ? activeSitemapNode(queryText) : activeNode;
  const active = name === resolvedActive;
  const hidden = isSitemapExcluded(queryText, name);
  const scopeTarget = parsed.isOrigin ? parsed.authority : `${parsed.path}/**`;

  const moreScopeSub = [];
  if (parsed.isOrigin && !parsed.isIP && parsed.parentDomain) {
    moreScopeSub.push(
      {
        id: "scope-domain-include",
        label: `Include *.${parsed.parentDomain}`,
        icon: "shield-plus",
        action: { type: "scope-domain", node: name, status: "in" },
      },
      {
        id: "scope-domain-exclude",
        label: `Exclude *.${parsed.parentDomain}`,
        icon: "shield-minus",
        danger: true,
        action: { type: "scope-domain", node: name, status: "out" },
      },
      "sep",
    );
  }
  if (!parsed.isOrigin) {
    moreScopeSub.push(
      { heading: parsed.authority },
      {
        id: "scope-host-include",
        label: "Include host",
        icon: "shield-plus",
        action: { type: "scope-host", node: name, status: "in" },
      },
      {
        id: "scope-host-exclude",
        label: "Exclude host",
        icon: "shield-minus",
        danger: true,
        action: { type: "scope-host", node: name, status: "out" },
      },
      "sep",
    );
  }
  moreScopeSub.push(
    {
      id: "scope-global-exclude",
      label: "Exclude in all projects",
      icon: "globe",
      danger: true,
      action: { type: "scope-global-exclude", node: name },
    },
    "sep",
    {
      id: "scope-custom",
      label: "Custom rule…",
      icon: "pen",
      action: { type: "scope-custom", node: name },
    },
    {
      id: "scope-check-compass",
      label: "Check in Compass",
      icon: "flask",
      action: { type: "scope-check-compass", node: name },
    },
  );

  const actions = scope ? availableScopeActions(scope) : { include: true, exclude: true };
  const scopeItems = [
    { heading: `Scope · ${scopeTarget}` },
    ...(actions.include
      ? [
          {
            id: "scope-include",
            label: "Include in scope",
            icon: "shield-plus",
            action: { type: "scope-put", node: name, status: "in" },
          },
        ]
      : []),
    ...(actions.exclude
      ? [
          {
            id: "scope-exclude",
            label: "Exclude from scope",
            icon: "shield-minus",
            danger: true,
            action: { type: "scope-put", node: name, status: "out" },
          },
        ]
      : []),
    {
      id: "scope-more",
      label: "More scope",
      icon: "compass",
      sub: moreScopeSub,
    },
  ];

  const queryItems = active
    ? [{ id: "query-clear", label: "Clear node filter", icon: "x", action: { type: "query-choose", node: name } }]
    : hidden
      ? [{ id: "query-show", label: "Show in query", icon: "eye", action: { type: "query-exclude", node: name } }]
      : [
          { id: "query-filter", label: "Filter to this node", icon: "filter", action: { type: "query-choose", node: name } },
          { id: "query-hide", label: "Hide from query", icon: "eye-off", action: { type: "query-exclude", node: name } },
        ];

  const copySub = [
    { id: "copy-url", label: "URL", icon: "copy", action: { type: "copy", label: "URL", text: name } },
    {
      id: "copy-host",
      label: `Host (${parsed.authority})`,
      icon: "copy",
      action: { type: "copy", label: "host", text: parsed.authority },
    },
    ...(!parsed.isOrigin
      ? [
          {
            id: "copy-path",
            label: `Path (${parsed.path})`,
            icon: "copy",
            action: { type: "copy", label: "path", text: parsed.path },
          },
        ]
      : []),
    {
      id: "copy-query-term",
      label: "Query term",
      icon: "filter",
      action: { type: "copy", label: "query term", text: sitemapTerm(name) },
    },
  ];

  const treeItems = node.HasChildren
    ? [
        {
          id: "tree-toggle",
          label: open ? "Collapse" : "Expand",
          icon: open ? "chevron-down" : "chevron-right",
          action: { type: "tree-toggle", node: name },
        },
        {
          id: "tree-expand-subtree",
          label: "Expand all below",
          icon: "chevrons-up-down",
          action: { type: "tree-expand-subtree", node: name },
        },
      ]
    : [];

  return [
    ...scopeItems,
    "sep",
    ...queryItems,
    "sep",
    { id: "copy", label: "Copy", icon: "copy", sub: copySub },
    ...treeItems,
  ];
}

/**
 * Formats the Sitemap context menu header's scope verdict line and status dot
 * (`"off" | "in" | "excluded" | "out"`). Immediately reflects the node's known
 * status while `checkResult` is loading, then displays the deciding rule and
 * owner (`Project`, `Built-in`, `Global`, extension name, or `Unmatched policy`).
 */
export function formatScopeVerdict({ scopeEnabled, inScope, defaultPolicy, checkResult = null }) {
  const enabled = checkResult ? checkResult.scopeEnabled : scopeEnabled;
  if (!enabled) {
    return { status: "off", text: "Scope is off · everything is captured" };
  }
  if (checkResult) {
    if (checkResult.rule) {
      const excluded = checkResult.rule.action === "exclude";
      const verb = excluded ? "Excluded" : "Included";
      const owner = checkResult.rule.ownerLabel || "Project";
      const pattern = checkResult.rule.pattern?.text ?? readableRule(checkResult.rule).text;
      return {
        status: excluded ? "excluded" : "in",
        text: `${verb} · ${owner}: ${pattern}`,
      };
    }
    return {
      status: checkResult.inScope ? "in" : "out",
      text: `${checkResult.inScope ? "In scope" : "Out of scope"} · Unmatched policy`,
    };
  }
  if (inScope) return { status: "in", text: "In scope" };
  if (defaultPolicy === "in") return { status: "excluded", text: "Excluded from scope" };
  return { status: "out", text: "Out of scope" };
}
