// Pure Sitemap scope action helpers: placeholder-to-RE2 path translation,
// reusable rule draft construction, mutation & Undo orchestration over the
// Scope store, and toast descriptor formatting.
//
// Plain module: no Svelte component dependencies.
import { get } from "svelte/store";
import { quoteMeta, readablePattern, readableRule, ruleFields } from "../compass/scopeRules.js";
import { boundAction } from "../service/boundAction.js";
import { ruleErrorText } from "../../stores/createScopeStore.js";
import { parseSitemapNode } from "./sitemapMenu.js";

export { quoteMeta };

const PLACEHOLDER_RE = /\{(int|uuid|hash)\}/g;

const PLACEHOLDER_PATTERNS = {
  int: "[0-9]+",
  uuid: "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}",
  hash: "([0-9a-fA-F]{32}|[0-9a-fA-F]{40}|[0-9a-fA-F]{64})",
};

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
    out += quoteMeta(trimmed.slice(last, match.index));
    out += PLACEHOLDER_PATTERNS[match[1]];
    last = match.index + match[0].length;
  }
  out += quoteMeta(trimmed.slice(last));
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

function matchScopePart(pattern, value) {
  if (!pattern) return true;
  let source = pattern;
  let flags = "";
  if (source.startsWith("(?i)")) {
    source = source.slice(4);
    flags = "i";
  }
  try {
    return new RegExp(`^(?:${source})$`, flags).test(value ?? "");
  } catch {
    return false;
  }
}

function defaultPortForScheme(scheme) {
  if (scheme === "https") return "443";
  if (scheme === "http") return "80";
  return "";
}

function ruleMatchesOrigin(rule, parsed) {
  if (!matchScopePart(rule.scheme, parsed.scheme)) return false;
  if (!matchScopePart(rule.host, parsed.host)) return false;
  if (rule.port) {
    const port = parsed.port || defaultPortForScheme(parsed.scheme);
    if (!matchScopePart(rule.port, port)) return false;
  }
  return true;
}

function ruleTargetsDescendantPath(rulePath, nodePath) {
  if (!rulePath) return false;
  if (!nodePath) return true;
  const readable = readablePattern(rulePath).replace(/\/\*\*$/, "");
  return readable.startsWith(`${nodePath}/`);
}

/**
 * True when an out-of-scope branch node has at least one enabled `include`
 * rule targeting a subpath beneath it (and is not blocked by an enabled
 * host-wide or ancestor `exclude` rule). Lets collapsed Sitemap nodes show
 * partial scope status before their children are expanded.
 */
export function hasInScopeDescendantRule(node, scopeState) {
  if (!scopeState?.enabled) return false;
  if (node && typeof node === "object" && node.HasChildren === false) return false;
  const rules = scopeState.rules ?? (scopeState.sections ?? []).flatMap((s) => s.rules);
  if (!rules.length) return false;
  const parsed = toParsed(node);
  const nodePath = parsed.isOrigin ? "" : parsed.path.replace(/\/+$/, "");

  const hasMatchingInclude = rules.some(
    (r) =>
      r.enabled &&
      r.action === "include" &&
      Boolean(r.path) &&
      ruleMatchesOrigin(r, parsed) &&
      ruleTargetsDescendantPath(r.path, nodePath),
  );
  if (!hasMatchingInclude) return false;

  // Excludes take precedence over includes: a host-wide exclude (empty path)
  // or an exclude covering this path subtree prevents any descendant from being in scope.
  const blockedByBroadExclude = rules.some((r) => {
    if (!r.enabled || r.action !== "exclude" || !ruleMatchesOrigin(r, parsed)) return false;
    if (!r.path) return true;
    if (!nodePath) return false;
    return matchScopePart(r.path, `${nodePath}/_`) && matchScopePart(r.path, nodePath);
  });
  return !blockedByBroadExclude;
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
 * for a Sitemap scope mutation result.
 */
export function formatScopeMutationToast({ targetLabel, status, result, scopeEnabled, defaultPolicy }) {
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
    if (status === "in" && defaultPolicy === "in") {
      return {
        kind: "neutral",
        message: `${base} · unmatched in scope`,
        action: { label: "Make out of scope", type: "set-policy-out" },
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
  if (status === "in" && defaultPolicy === "in" && (result.added || result.enabled)) {
    return {
      kind: "neutral",
      message: `${outcome} · unmatched in scope`,
      action: { label: "Make out of scope", type: "set-policy-out" },
    };
  }
  return {
    kind: "neutral",
    message: outcome,
    action: { label: "Undo", type: "undo" },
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
