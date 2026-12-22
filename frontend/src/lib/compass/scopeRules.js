// Scope rules as a tester reads them. Pure: no Svelte, no CodeMirror, so
// Compass, Settings › Scope and their tests share it. The service judges
// every pattern (RE2); nothing here parses a regex.

/**
 * A pattern as a tester reads it: `(.*\.)?host` and `.*\.host` read
 * `*.host`, a trailing `(/.*)?` reads `/**`, `.*` reads `*`, and escapes
 * are dropped. The raw pattern shows on hover.
 */
export function readablePattern(pattern) {
  if (!pattern) return "";
  return pattern
    .replace(/^\(\.\*\\\.\)\?/, "*.")
    .replace(/^\.\*\\\./, "*.")
    .replace(/\(\/\.\*\)\?$/, "/**")
    .replace(/\.\*/g, "*")
    .replace(/\\(.)/g, "$1");
}

/**
 * Where to underline a pattern error the service gave, `{position, message}`,
 * as character offsets `{from, to}` into `pattern`, or null when Go names no
 * fragment (position -1). `position` is a byte offset into the UTF-8
 * pattern. The fragment is the last one the message quotes in backticks;
 * without one, the underline runs to the end.
 */
export function errorRange(pattern, { position, message } = {}) {
  if (!pattern || !(position >= 0)) return null;
  const bytes = new TextEncoder().encode(pattern);
  const from = Math.min(new TextDecoder().decode(bytes.slice(0, position)).length, pattern.length - 1);
  const quoted = [...(message ?? "").matchAll(/`([^`]*)`/g)].at(-1)?.[1];
  const to = quoted && pattern.startsWith(quoted, from) ? from + quoted.length : pattern.length;
  return { from, to: Math.max(to, from + 1) };
}

/** A literal as a pattern, escaped as Go's regexp.QuoteMeta escapes it. */
export const quoteMeta = (text) => String(text ?? "").replace(/[\\.+*?()|[\]{}^$]/g, "\\$&");

const IP = /^(\d{1,3}(\.\d{1,3}){3}|.*:.*)$/;

/** Whether `host` is an IPv4 or IPv6 address literal. */
export const isIPHost = (host) => IP.test(String(host ?? ""));

/**
 * The parent domain for a multi-label domain host (`api.acme.test` → `acme.test`,
 * `acme.test` → `acme.test`), or `null` for IP addresses and single-label hosts.
 */
export function parentDomainOf(host) {
  const value = String(host ?? "");
  if (!value || isIPHost(value) || !value.includes(".")) return null;
  const labels = value.split(".");
  return labels.length > 2 ? labels.slice(1).join(".") : value;
}

/**
 * A URL as typed, trimmed, with `https://` in front when it has no `://`.
 * The service reads `localhost:3000/api` as scheme `localhost`, so the app
 * names the scheme before it sends a URL or reads presets from it. Blank
 * stays blank.
 */
export function withScheme(text) {
  const url = (text ?? "").trim();
  return !url || url.includes("://") ? url : `https://${url}`;
}

/**
 * A URL's parts as the presets read them: no scheme means https, and a URL
 * that names a scheme but doesn't parse gives null, as the service treats
 * it. The path is decoded and the query dropped, as the service matches.
 */
function presetParts(text) {
  const url = withScheme(text);
  if (!url) return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!parsed.hostname) return null;
  let path = parsed.pathname || "/";
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the path as written.
  }
  // The host as typed (the URL API would give a non-ASCII name in punycode,
  // which the service doesn't match), less any user info and port.
  const authority = url.replace(/^[^:]+:\/\//, "").split(/[/?#]/)[0].replace(/^.*@/, "");
  const host = (authority.match(/^\[([^\]]*)\]/)?.[1] ?? authority.replace(/:\d*$/, "")).toLowerCase();
  return { scheme: parsed.protocol.slice(0, -1), host, port: authority.match(/:(\d+)$/)?.[1] ?? "", path };
}

/**
 * Rules ready-made from a URL, for the rule modal's From URL buttons: this
 * host; this domain and its subdomains (the host's parent domain, not for
 * an IP address); this path and below (the URL's directory, below the
 * root); and only this exact URL (scheme, host, the port the URL names,
 * and path). Each is
 * `{key, label, rule}`, `rule` holding only the patterns it sets.
 */
export function urlPresets(text) {
  const parts = presetParts(text);
  if (!parts) return [];
  const host = quoteMeta(parts.host);
  const presets = [{ key: "host", label: "This host", rule: { host } }];
  if (!isIPHost(parts.host)) {
    const parent = parentDomainOf(parts.host) ?? parts.host;
    presets.push({ key: "domain", label: "This domain and its subdomains", rule: { host: `(.*\\.)?${quoteMeta(parent)}` } });
  }
  const directory = parts.path.replace(/\/[^/]*$/, "");
  if (directory) presets.push({ key: "path", label: "This path and below", rule: { host, path: `${quoteMeta(directory)}(/.*)?` } });
  const port = parts.port ? { port: parts.port } : {};
  presets.push({ key: "exact", label: "Only this exact URL", rule: { scheme: parts.scheme, host, ...port, path: quoteMeta(parts.path) } });
  return presets;
}

const PARTS = [
  ["scheme", "Scheme"],
  ["host", "Host"],
  ["port", "Port"],
  ["path", "Path"],
];

/**
 * A rule as one URL-shaped pattern, `scheme://host:port/path`, leaving out
 * the parts the rule leaves empty: its readable parts (`scheme` with its
 * `://`, `host`, `port` with its `:`, `path`), `text`, the whole line, and
 * `raw`, each part it sets as the service matches it, one per line. A rule
 * with no host reads `*` for it, unless its path already starts with `*`.
 */
export function readableRule(rule) {
  const path = readablePattern(rule.path);
  const parts = {
    scheme: rule.scheme ? `${readablePattern(rule.scheme)}://` : "",
    host: readablePattern(rule.host) || (path.startsWith("*") ? "" : "*"),
    port: rule.port ? `:${readablePattern(rule.port)}` : "",
    path,
  };
  const raw = PARTS.filter(([key]) => rule[key]).map(([key, label]) => `${label} ${rule[key]}`);
  return {
    ...parts,
    text: `${parts.scheme}${parts.host}${parts.port}${parts.path}`,
    raw: raw.length ? raw.join("\n") : "Any URL",
  };
}

/** The default policy as the toolbar's Unmatched menu and Home read it: "in" In scope, "out" Out of scope. */
export const policyLabel = (policy) => (policy === "in" ? "In scope" : "Out of scope");

/**
 * Whether the Include rules decide nothing: the switch is on, unmatched
 * requests are already in scope, and an Include rule is on. Marasi checks
 * the excludes first, then the includes, then the default policy, so an
 * include only matters when the default policy is out.
 */
export const includesIdle = ({ enabled, defaultPolicy, rules = [] }) =>
  Boolean(enabled) && defaultPolicy === "in" && rules.some((r) => r.action === "include" && r.enabled);

/** Rows by readable pattern, then by id (a number, or a global's UUID). */
export const byPattern = (a, b) => (a.pattern.text < b.pattern.text ? -1 : a.pattern.text > b.pattern.text ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** What the rule modal saves of a draft: its action, patterns and note, never its on/off. */
export const ruleFields = ({ action, scheme, host, port, path, note }) => ({ action, scheme, host, port, path, note });

/**
 * Initial `{ draft, preset }` state for the Compass rule modal (`RuleModal`):
 * - Editing an existing `rule` loads its fields with no preset selected.
 * - A new rule with an explicit `draft` (such as from a Sitemap node with
 *   placeholder-to-RE2 patterns already translated) preserves that draft
 *   while leaving `From URL` free for live dry-run matching and manual preset
 *   switches.
 * - A new rule with only `url` starts on its narrowest directory preset.
 */
export function initialRuleDraft({ rule = null, url = "", draft = null } = {}) {
  const lead = rule?.action ?? draft?.action ?? "include";
  const base = { scheme: "", host: "", port: "", path: "", note: "", action: lead };
  if (rule) {
    return {
      draft: { ...base, scheme: rule.scheme, host: rule.host, port: rule.port, path: rule.path, note: rule.note },
      preset: null,
    };
  }
  if (draft) {
    return {
      draft: {
        ...base,
        scheme: draft.scheme ?? "",
        host: draft.host ?? "",
        port: draft.port ?? "",
        path: draft.path ?? "",
        note: draft.note ?? "",
        action: draft.action ?? lead,
      },
      preset: null,
    };
  }
  if (url) {
    const start = urlPresets(url).find((p) => p.key === "path") ?? urlPresets(url)[0];
    if (start) {
      return {
        draft: { ...base, ...start.rule },
        preset: start.key,
      };
    }
  }
  return { draft: base, preset: null };
}
