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
