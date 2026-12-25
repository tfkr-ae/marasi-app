// Pure Sitemap scope action helpers: placeholder-to-RE2 path translation,
// reusable rule draft construction, mutation & Undo orchestration over the
// Scope store, and toast descriptor formatting.
//
// Plain module: no Svelte component dependencies.
import { get } from "svelte/store";
import { quoteMeta, readablePattern, readableRule, ruleFields } from "../compass/scopeRules.js";
import { boundAction } from "../service/boundAction.js";
import { ruleErrorText } from "../../stores/createScopeStore.js";
import { parseSitemapNode, sampleUrlForNode } from "./sitemapMenu.js";

export { quoteMeta };

const PLACEHOLDER_RE = /\{(int|uuid|hash)\}/g;

const PLACEHOLDER_PATTERNS = {
  int: "[0-9]+",
  uuid: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
  hash: "([0-9a-fA-F]{32}|[0-9a-fA-F]{40}|[0-9a-fA-F]{64})",
};

/**
 * Decodes valid percent-escape sequences in a Sitemap path segment to match
 * Go's decoded `URL.Path`, which Marasi's scope matcher evaluates rules against.
 * Leaves malformed percent sequences intact.
 */
function decodeSitemapPath(raw) {
  return String(raw ?? "").replace(/(?:%[0-9a-fA-F]{2})+/g, (seq) => {
    try {
      return decodeURIComponent(seq);
    } catch {
      return seq;
    }
  });
}

/**
 * Translates a Sitemap path (including collapsed `{int}`, `{uuid}`, and
 * `{hash}` placeholders) into an RE2 path pattern covering that path and
 * everything below it (`(/.*)?`). Returns `""` for empty or root paths.
 */
export function sitemapPathToPattern(path) {
  const trimmed = String(path ?? "").replace(/\/+$/, "");
  if (!trimmed) return "";
  let out = "";
  let last = 0;
  for (const match of trimmed.matchAll(PLACEHOLDER_RE)) {
    out += quoteMeta(decodeSitemapPath(trimmed.slice(last, match.index)));
    out += PLACEHOLDER_PATTERNS[match[1]];
    last = match.index + match[0].length;
  }
  out += quoteMeta(decodeSitemapPath(trimmed.slice(last)));
  return `${out}(/.*)?`;
}

function toParsed(nodeOrParsed) {
  if (nodeOrParsed && typeof nodeOrParsed === "object" && "parentDomain" in nodeOrParsed && "sampleUrl" in nodeOrParsed) {
    return nodeOrParsed;
  }
  const nodeName = typeof nodeOrParsed === "string" ? nodeOrParsed : nodeOrParsed?.Name;
  return parseSitemapNode(nodeName);
}

/**
 * Builds a rule draft `{ action, scheme, host, port, path, note }` from any
 * Sitemap node (origin or path, with placeholder-to-RE2 translation applied
 * automatically). Leaves `port` empty when the node has no explicit port.
 */
export function sitemapRuleDraft(node, action = "include") {
  const parsed = toParsed(node);
  return {
    action,
    scheme: "",
    host: quoteMeta(parsed.host),
    port: parsed.port ? quoteMeta(parsed.port) : "",
    path: parsed.isOrigin ? "" : sitemapPathToPattern(parsed.path),
    note: "",
  };
}

/**
 * Builds a domain-and-subdomains rule draft (`(.*\.)?<parentDomain>`, matching
 * Compass's "This domain and its subdomains" preset) for a Sitemap node, or
 * `null` when the host is an IP address or has no parent domain.
 */
export function sitemapDomainRuleDraft(node, action = "include") {
  const parsed = toParsed(node);
  if (parsed.isIP || !parsed.parentDomain) return null;
  return {
    action,
    scheme: "",
    host: `(.*\\.)?${quoteMeta(parsed.parentDomain)}`,
    port: "",
    path: "",
    note: "",
  };
}

/** Returns the canonical parent origin URL (`<scheme>://<authority>`) for a Sitemap node. */
export function sitemapParentOrigin(node) {
  const parsed = toParsed(node);
  return `${parsed.scheme}://${parsed.authority}`;
}

/**
 * Builds `CompassRule` modal metadata for a Sitemap node, supplying its
 * concrete `sampleUrl` for live dry-run matching alongside the pre-filled
 * `draft` (with placeholder-to-RE2 translation already applied).
 */
export function sitemapCustomRuleMeta(node) {
  const parsed = toParsed(node);
  return {
    rule: null,
    url: parsed.sampleUrl,
    draft: sitemapRuleDraft(parsed, "include"),
  };
}

/** Readable target label for toasts: `<authority>` on origins, `<authority><path>` on paths. */
export function sitemapTargetLabel(node) {
  const parsed = toParsed(node);
  return parsed.isOrigin ? parsed.authority : `${parsed.authority}${parsed.path}`;
}

function compileScopePart(pattern) {
  if (!pattern) return { any: true, unsupported: false, re: null };
  let source = pattern;
  let flags = "";
  const leadingFlags = source.match(/^\(\?([ims]+)\)/);
  if (leadingFlags) {
    source = source.slice(leadingFlags[0].length);
    flags = [...new Set(leadingFlags[1])].join("");
  }
  try {
    return { any: false, unsupported: false, re: new RegExp(`^(?:${source})$`, flags) };
  } catch {
    return { any: false, unsupported: true, re: null };
  }
}

function testCompiledPart(compiled, value) {
  if (compiled.any) return true;
  if (!compiled.re) return false;
  return compiled.re.test(value ?? "");
}

function defaultPortForScheme(scheme) {
  if (scheme === "https" || scheme === "wss") return "443";
  return "80";
}

function originPartsOf(parsed) {
  return {
    scheme: parsed.scheme,
    host: parsed.host,
    port: parsed.port || defaultPortForScheme(parsed.scheme),
  };
}

function compiledMatchesOrigin(entry, parts) {
  return (
    testCompiledPart(entry.host, parts.host) &&
    testCompiledPart(entry.port, parts.port) &&
    testCompiledPart(entry.scheme, parts.scheme)
  );
}

function compiledMatchesParts(entry, parts) {
  return compiledMatchesOrigin(entry, parts) && testCompiledPart(entry.path, parts.path);
}

function ruleTargetsDescendantPath(rulePath, nodePath, hasPlaceholders = false) {
  if (!rulePath) return false;
  if (!nodePath) return true;
  const decoded = decodeSitemapPath(nodePath);
  const readable = readablePattern(rulePath).replace(/\/\*\*$/, "");
  if (readable.startsWith(`${decoded}/`)) return true;
  if (hasPlaceholders) {
    const prefix = sitemapPathToPattern(nodePath).replace(/\(\/\.\*\)\?$/, "");
    if (prefix && rulePath.startsWith(`${prefix}/`)) return true;
  }
  return false;
}

/**
 * Compiles enabled scope rules once for fast client-side evaluation against
 * Sitemap nodes, following Marasi's `scope/match.go` precedence: enabled
 * excludes first (by id), then enabled includes (by id), otherwise unmatched.
 *
 * Ignores `scopeState.enabled` and `scopeState.defaultPolicy` so callers can
 * ask whether a node matches explicit scope rules regardless of the unmatched
 * policy.
 */
export function createScopeMatcher(scopeState) {
  const rawRules = scopeState?.rules ?? (scopeState?.sections ?? []).flatMap((s) => s.rules);
  const enabledRules = rawRules
    .filter((r) => r.enabled)
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const excludes = [];
  const includes = [];
  let hasUnsupportedRules = false;

  for (const rule of enabledRules) {
    const entry = {
      rule,
      scheme: compileScopePart(rule.scheme),
      host: compileScopePart(rule.host),
      port: compileScopePart(rule.port),
      path: compileScopePart(rule.path),
    };
    if (entry.scheme.unsupported || entry.host.unsupported || entry.port.unsupported || entry.path.unsupported) {
      hasUnsupportedRules = true;
    }
    if (rule.action === "exclude") excludes.push(entry);
    else includes.push(entry);
  }

  function matchNode(node) {
    const parsed = toParsed(node);
    const parts = {
      ...originPartsOf(parsed),
      path: parsed.isOrigin ? "/" : decodeSitemapPath(sampleUrlForNode(parsed.path)),
    };
    for (const entry of excludes) {
      if (compiledMatchesParts(entry, parts)) return { decision: "exclude", rule: entry.rule };
    }
    for (const entry of includes) {
      if (compiledMatchesParts(entry, parts)) return { decision: "include", rule: entry.rule };
    }
    return { decision: "unmatched", rule: null };
  }

  function matchesIncludeRule(node) {
    return matchNode(node).decision === "include";
  }

  function hasIncludedDescendant(node) {
    if (node && typeof node === "object" && node.HasChildren === false) return false;
    if (!includes.length) return false;
    const parsed = toParsed(node);
    const nodePath = parsed.isOrigin ? "" : parsed.path.replace(/\/+$/, "");
    const sampleNodePath = nodePath ? decodeSitemapPath(sampleUrlForNode(nodePath)) : "";
    const originParts = originPartsOf(parsed);

    const hasMatchingInclude = includes.some(
      (entry) =>
        Boolean(entry.rule.path) &&
        compiledMatchesOrigin(entry, originParts) &&
        ruleTargetsDescendantPath(entry.rule.path, nodePath, parsed.hasPlaceholders),
    );
    if (!hasMatchingInclude) return false;

    // Excludes take precedence over includes: a host-wide exclude (empty path)
    // or an exclude covering this path subtree prevents any descendant from being in scope.
    const blockedByBroadExclude = excludes.some((entry) => {
      if (!compiledMatchesOrigin(entry, originParts)) return false;
      if (!entry.rule.path) return true;
      if (!sampleNodePath) return false;
      return testCompiledPart(entry.path, `${sampleNodePath}/_`) && testCompiledPart(entry.path, sampleNodePath);
    });
    return !blockedByBroadExclude;
  }

  return {
    hasUnsupportedRules,
    matchNode,
    matchesIncludeRule,
    hasIncludedDescendant,
  };
}

/**
 * True when `node` matches an enabled scope `include` rule and is not matched
 * by any enabled `exclude` rule, regardless of `defaultPolicy` or `enabled`.
 */
export function matchesIncludeRule(node, scopeState) {
  return createScopeMatcher(scopeState).matchesIncludeRule(node);
}

/**
 * True when an out-of-scope branch node has at least one enabled `include`
 * rule targeting a subpath beneath it (and is not blocked by an enabled
 * host-wide or ancestor `exclude` rule). Lets collapsed Sitemap nodes show
 * partial scope status before their children are expanded.
 */
export function hasInScopeDescendantRule(node, scopeState) {
  if (!scopeState?.enabled) return false;
  return createScopeMatcher(scopeState).hasIncludedDescendant(node);
}

function sameRulePattern(a, b) {
  return (
    a.action === b.action &&
    (a.scheme ?? "") === (b.scheme ?? "") &&
    (a.host ?? "") === (b.host ?? "") &&
    (a.port ?? "") === (b.port ?? "") &&
    (a.path ?? "") === (b.path ?? "")
  );
}

async function applyProjectRuleDraft({ scopeStore, sampleUrl, status, wanted }) {
  const action = boundAction(scopeStore.bind?.());
  const opposite = status === "in" ? "exclude" : "include";
  const reverse = { ...wanted, action: opposite };

  const state = get(scopeStore);
  const allRules = state.rules ?? (state.sections ?? []).flatMap((s) => s.rules);
  const projectRules = allRules.filter((r) => r.owner === "project");

  let deleted = null;
  let added = null;
  let enabled = null;

  const rev = projectRules.find((r) => sameRulePattern(r, reverse));
  if (rev) {
    await action.step(() => scopeStore.deleteRule(rev));
    deleted = rev;
    const afterDelete = await action.step(() => scopeStore.check(sampleUrl));
    if (afterDelete.inScope === (status === "in")) {
      return {
        testedUrl: afterDelete.testedUrl || sampleUrl,
        status,
        inScope: afterDelete.inScope,
        deleted,
        added: null,
        enabled: null,
        blockedBy: null,
      };
    }
  }

  const existing = projectRules.find((r) => sameRulePattern(r, wanted));
  if (!existing) {
    added = await action.step(() => scopeStore.saveRule(null, wanted));
  } else if (!existing.enabled) {
    await action.step(() => scopeStore.setRuleEnabled(existing.id, true));
    enabled = { ...existing, enabled: true };
  }

  const check = await action.step(() => scopeStore.check(sampleUrl));
  const blockedBy = check.inScope !== (status === "in") ? check.rule : null;
  return {
    testedUrl: check.testedUrl || sampleUrl,
    status,
    inScope: check.inScope,
    deleted,
    added,
    enabled,
    blockedBy,
  };
}

/**
 * Applies a one-click Include (`status: "in"`) or Exclude (`status: "out"`)
 * action for a Sitemap node.
 *
 * Ordinary nodes use `POST /scope/url` via `scopeStore.putURL`. Path nodes
 * containing `{int}`, `{uuid}`, or `{hash}` placeholders translate into RE2
 * rules via `scopeStore.saveRule` / `deleteRule` / `setRuleEnabled`, followed
 * by `scopeStore.check(sampleUrl)` to detect blocking rules.
 */
export async function applySitemapScopeAction({ scopeStore, node, status }) {
  const parsed = toParsed(node);
  if (!parsed.hasPlaceholders) {
    return await scopeStore.putURL(parsed.name, status);
  }
  const action = status === "in" ? "include" : "exclude";
  return await applyProjectRuleDraft({
    scopeStore,
    sampleUrl: parsed.sampleUrl,
    status,
    wanted: sitemapRuleDraft(parsed, action),
  });
}

/**
 * Applies `Include *.<parentDomain>` (`status: "in"`) or
 * `Exclude *.<parentDomain>` (`status: "out"`) for a domain Sitemap node,
 * matching Compass's domain-and-subdomains preset and reporting `blockedBy`
 * against the node's sample URL.
 */
export async function applySitemapDomainScopeAction({ scopeStore, node, status }) {
  const parsed = toParsed(node);
  const action = status === "in" ? "include" : "exclude";
  const wanted = sitemapDomainRuleDraft(parsed, action);
  if (!wanted) throw new Error("Node has no parent domain");
  return await applyProjectRuleDraft({
    scopeStore,
    sampleUrl: parsed.sampleUrl,
    status,
    wanted,
  });
}

/**
 * Creates a global exclude rule via `globalScopeStore.saveRule` (`POST /scope/globals`)
 * for the node's host, explicit port, and (on path nodes) translated RE2 path.
 */
export async function applySitemapGlobalExclude({ globalScopeStore, node }) {
  const parsed = toParsed(node);
  const draft = sitemapRuleDraft(parsed, "exclude");
  const rule = await globalScopeStore.saveRule(null, draft);
  return { rule, targetLabel: sitemapTargetLabel(parsed) };
}

/** Reverses `applySitemapGlobalExclude` by deleting the created global rule. */
export async function undoSitemapGlobalExclude({ globalScopeStore, rule }) {
  if (!rule) return;
  await globalScopeStore.deleteRule(rule);
}

/**
 * Reverses the exact rule changes reported by `applySitemapScopeAction` or
 * `scopeStore.putURL`: deletes `added`, disables `enabled`, and re-creates
 * `deleted` (preserving its disabled state if it had been off).
 */
export async function undoSitemapScopeResult({ scopeStore, result }) {
  if (!result) return;
  const action = boundAction(scopeStore.bind?.());
  if (result.added) {
    await action.step(() => scopeStore.deleteRule(result.added));
  }
  if (result.enabled) {
    await action.step(() => scopeStore.setRuleEnabled(result.enabled.id, false));
  }
  if (result.deleted) {
    const recreated = await action.step(() => scopeStore.saveRule(null, ruleFields(result.deleted)));
    if (result.deleted.enabled === false && recreated?.id != null) {
      await action.step(() => scopeStore.setRuleEnabled(recreated.id, false));
    }
  }
}

/**
 * Formats the toast descriptor `{ kind, message, action: { label, type } | null }`
 * for a Sitemap `Exclude in all projects` global rule creation.
 */
export function formatGlobalExcludeToast({ targetLabel, scopeEnabled }) {
  if (!scopeEnabled) {
    return {
      kind: "neutral",
      message: `Excluded ${targetLabel} globally · scope is off`,
      action: { label: "Turn scope on", type: "enable-scope" },
    };
  }
  return {
    kind: "neutral",
    message: `Excluded ${targetLabel} in all projects`,
    action: { label: "Undo", type: "undo" },
  };
}

/**
 * Formats the toast descriptor `{ kind, message, action: { label, type } | null }`
 * for a Sitemap scope mutation result. Keeps the confirmation simple
 * (`Included …` / `Excluded …` with Undo); the separate sticky reminder when
 * unmatched traffic is still captured comes from `formatUnmatchedCapturedToast`.
 */
export function formatScopeMutationToast({ targetLabel, status, result, scopeEnabled }) {
  if (result?.blockedBy) {
    const owner = result.blockedBy.ownerLabel || "Project";
    const pattern = result.blockedBy.pattern?.text ?? readableRule(result.blockedBy).text;
    return {
      kind: "warning",
      message: `Blocked by ${owner}: ${pattern}`,
      action: { label: "Open in Compass", type: "open-compass" },
    };
  }

  const mutated = Boolean(result?.added || result?.enabled || result?.deleted);
  if (!mutated) {
    const base = status === "in" ? `Already in scope: ${targetLabel}` : `Already excluded: ${targetLabel}`;
    if (!scopeEnabled) {
      return {
        kind: "neutral",
        message: `${base} · scope is off`,
        action: { label: "Turn scope on", type: "enable-scope" },
      };
    }
    return { kind: "neutral", message: base, action: null };
  }

  let outcome;
  if (result.added) {
    outcome = status === "in" ? `Included ${targetLabel}` : `Excluded ${targetLabel}`;
  } else if (result.enabled) {
    const actionWord = result.enabled.action === "exclude" ? "exclude" : "include";
    outcome = `Re-enabled ${actionWord} rule for ${targetLabel}`;
  } else {
    const actionWord = result.deleted.action === "exclude" ? "exclude" : "include";
    outcome = `Removed ${actionWord} rule for ${targetLabel}`;
  }

  if (!scopeEnabled) {
    return {
      kind: "neutral",
      message: `${outcome} · scope is off`,
      action: { label: "Turn scope on", type: "enable-scope" },
    };
  }
  return {
    kind: "neutral",
    message: outcome,
    action: { label: "Undo", type: "undo" },
  };
}

/** Confirmation message shown after toggling Unmatched traffic to out of scope. */
export const UNMATCHED_SKIPPED_MESSAGE = "Unmatched traffic is now skipped";

/**
 * Formats a separate sticky reminder toast when the user adds something to
 * scope while Scope is on and the Unmatched policy is still `"in"`, or returns
 * `null` otherwise.
 */
export function formatUnmatchedCapturedToast({ status, result, scopeEnabled, defaultPolicy }) {
  if (status !== "in" || !scopeEnabled || defaultPolicy !== "in") return null;
  if (result?.blockedBy) return null;
  if (!result?.added && !result?.enabled) return null;
  return {
    kind: "neutral",
    sticky: true,
    message: "Unmatched traffic still captured",
    action: { label: "Toggle", type: "set-policy-out" },
  };
}

/**
 * Formats a scope write refusal for an error toast, giving a clear message
 * when an older Marasi service does not support `POST /scope/url`.
 */
export function scopeWriteErrorText(err) {
  if ((err?.status === 404 || err?.status === 405) && (err?.code === "http_error" || err?.code === "not_found")) {
    return "this Marasi service does not support URL scope updates";
  }
  return ruleErrorText(err);
}
