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
const literal = (text) => text.replace(/[\\.+*?()|[\]{}^$]/g, "\\$&");

const IP = /^(\d{1,3}(\.\d{1,3}){3}|.*:.*)$/;

/**
 * A URL's parts as the presets read them: no scheme means https, and a URL
 * that names a scheme but doesn't parse gives null, as the service treats
 * it. The path is decoded and the query dropped, as the service matches.
 */
function presetParts(text) {
  let url = (text ?? "").trim();
  if (!url) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `https://${url}`;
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
  return { scheme: parsed.protocol.slice(0, -1), host, path };
}

/**
 * Rules ready-made from a URL, for the rule modal's From URL buttons: this
 * host; this domain and its subdomains (the host's parent domain, not for
 * an IP address); this path and below (the URL's directory, below the
 * root); and only this exact URL (scheme, host and path). Each is
 * `{key, label, rule}`, `rule` holding only the patterns it sets.
 */
export function urlPresets(text) {
  const parts = presetParts(text);
  if (!parts) return [];
  const host = literal(parts.host);
  const presets = [{ key: "host", label: "This host", rule: { host } }];
  if (!IP.test(parts.host)) {
    const labels = parts.host.split(".");
    const parent = labels.length > 2 ? labels.slice(1).join(".") : parts.host;
    presets.push({ key: "domain", label: "This domain and its subdomains", rule: { host: `(.*\\.)?${literal(parent)}` } });
  }
  const directory = parts.path.replace(/\/[^/]*$/, "");
  if (directory) presets.push({ key: "path", label: "This path and below", rule: { host, path: `${literal(directory)}(/.*)?` } });
  presets.push({ key: "exact", label: "Only this exact URL", rule: { scheme: parts.scheme, host, path: literal(parts.path) } });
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
