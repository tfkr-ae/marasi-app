// Host normalization shared across the Launchpad API adapter, store, host
// grouping and URL context trees.

/** Normalizes a host string to trimmed lowercase, or "" when absent or blank. */
export const normalizeHost = (host) => (typeof host === "string" ? host.trim().toLowerCase() : "");

/** Returns distinct non-empty normalized host strings in order, or [] for non-arrays. */
export function normalizeHosts(hosts) {
  if (!Array.isArray(hosts)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of hosts) {
    const host = normalizeHost(raw);
    if (!host || seen.has(host)) continue;
    seen.add(host);
    out.push(host);
  }
  return out;
}

// Splits a normalized `host[:port]` (including bracketed IPv6 `[::1]:9080`)
// into `{ hostname, port }` so same-host port differences can show as `:9080`.
function splitHostPort(host) {
  if (host.startsWith("[")) {
    const close = host.indexOf("]");
    if (close < 0) return { hostname: host, port: "" };
    const hostname = host.slice(0, close + 1);
    const rest = host.slice(close + 1);
    return rest.startsWith(":") ? { hostname, port: rest.slice(1) } : { hostname, port: "" };
  }
  const colon = host.lastIndexOf(":");
  // Multiple colons without brackets (bare IPv6) have no port.
  if (colon <= 0 || host.indexOf(":") !== colon) return { hostname: host, port: "" };
  return { hostname: host.slice(0, colon), port: host.slice(colon + 1) };
}

/**
 * Compact label for an entry whose host differs from its enclosing Host group:
 * returns `null` when it matches (or either host is absent), `:<port>` when
 * only the port differs, and the full normalized `host[:port]` otherwise.
 */
export function mismatchedHostLabel(entryHost, groupHost) {
  const entry = normalizeHost(entryHost);
  const group = normalizeHost(groupHost);
  if (!entry || !group || entry === group) return null;
  const e = splitHostPort(entry);
  const g = splitHostPort(group);
  if (e.hostname === g.hostname && e.port) return `:${e.port}`;
  return entry;
}
