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
