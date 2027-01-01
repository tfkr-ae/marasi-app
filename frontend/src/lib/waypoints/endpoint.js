// Zero-dependency canonical endpoint parser and port-aware multi-hop resolver
// for hosts-style Waypoints. Mirrors Marasi's `domain/waypoint_hosts.go`
// (`ParseWaypointEndpoint`, `WaypointSnapshot.Resolve`) and Go's `netip.ParseAddr`.

const MAX_HOST_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;

function isASCIIAlnum(code) {
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) // a-z
  );
}

function parseIPv4(raw) {
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  const nums = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums.join(".");
}

/**
 * Parses an IPv6 literal (without brackets or zone) and returns its RFC 5952
 * canonical lowercase string, or null if invalid.
 *
 * Matches Go's `netip.ParseAddr`: embedded dotted-quad IPv4 is only permitted
 * as the trailing 32 bits of the address (never on the left side before `::`).
 */
function parseIPv6(raw) {
  if (!raw || raw.includes("%")) return null;
  const doubleColon = raw.indexOf("::");
  if (doubleColon !== -1 && raw.indexOf("::", doubleColon + 1) !== -1) return null;

  const parseGroups = (segment, allowIPv4) => {
    if (segment === "") return [];
    const tokens = segment.split(":");
    const groups = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes(".")) {
        // Embedded IPv4 must be the final token of the entire address (never before ::).
        if (!allowIPv4 || i !== tokens.length - 1) return null;
        const v4 = parseIPv4(tok);
        if (!v4) return null;
        const octets = v4.split(".").map(Number);
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(tok)) return null;
        groups.push(parseInt(tok, 16));
      }
    }
    return groups;
  };

  let groups;
  if (doubleColon !== -1) {
    const left = parseGroups(raw.slice(0, doubleColon), false);
    const right = parseGroups(raw.slice(doubleColon + 2), true);
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...new Array(missing).fill(0), ...right];
  } else {
    groups = parseGroups(raw, true);
    if (!groups || groups.length !== 8) return null;
  }

  // IPv4-mapped (::ffff:a.b.c.d) formats the last 32 bits as dotted IPv4 (matching Go netip).
  const isV4Mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff;
  if (isV4Mapped) {
    const a = (groups[6] >> 8) & 0xff;
    const b = groups[6] & 0xff;
    const c = (groups[7] >> 8) & 0xff;
    const d = groups[7] & 0xff;
    return `::ffff:${a}.${b}.${c}.${d}`;
  }

  // RFC 5952: compress the longest run of >= 2 zero 16-bit groups (first wins ties).
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    const len = j - i;
    if (len >= 2 && len > bestLen) {
      bestStart = i;
      bestLen = len;
    }
    i = j;
  }

  const hex = groups.map((g) => g.toString(16));
  if (bestStart === -1) return hex.join(":");
  const before = hex.slice(0, bestStart).join(":");
  const after = hex.slice(bestStart + bestLen).join(":");
  return `${before}::${after}`;
}

/** Formats a canonical host with an optional port, bracketing IPv6 literals when a port is present. */
export function formatHostMaybePort(host, port) {
  if (!port) return host;
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}

function parseWaypointPort(raw) {
  if (!raw) return { error: "port is empty" };
  if (!/^\d+$/.test(raw)) return { error: "port must be a number from 1 to 65535" };
  const port = Number(raw);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    return { error: "port must be between 1 and 65535" };
  }
  return { port: String(port) };
}

function parseWaypointHost(raw) {
  if (!raw) return { error: "host is empty" };
  const v4 = parseIPv4(raw);
  if (v4) return { host: v4 };
  if (/^[0-9.]+$/.test(raw)) return { error: "invalid IPv4 address" };
  if (raw.length > MAX_HOST_LENGTH) {
    return { error: `hostname exceeds ${MAX_HOST_LENGTH} characters` };
  }
  const labels = raw.split(".");
  for (const label of labels) {
    if (label.length === 0 || label.length > MAX_LABEL_LENGTH) {
      return { error: "invalid hostname label" };
    }
    if (!isASCIIAlnum(label.charCodeAt(0)) || !isASCIIAlnum(label.charCodeAt(label.length - 1))) {
      return { error: "hostname labels must start and end with a letter or digit" };
    }
    for (let i = 1; i < label.length - 1; i++) {
      const code = label.charCodeAt(i);
      if (!isASCIIAlnum(code) && code !== 45 /* - */ && code !== 95 /* _ */) {
        return { error: "hostname contains invalid character" };
      }
    }
  }
  return { host: raw.toLowerCase() };
}

/**
 * Parses and validates one host or host:port token (mirroring
 * `domain.ParseWaypointEndpoint` in Marasi).
 */
export function parseWaypointEndpoint(raw) {
  if (!raw) return { error: "empty host" };
  if (raw.includes("://")) return { error: `scheme is not allowed in "${raw}"` };
  if (/[/\\?#@*]/.test(raw)) return { error: `invalid characters in "${raw}"` };
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return { error: `invalid characters in "${raw}"` };
  }

  if (raw.startsWith("[")) {
    const closeIdx = raw.indexOf("]");
    if (closeIdx < 0) return { error: `unclosed IPv6 bracket in "${raw}"` };
    const inner = raw.slice(1, closeIdx);
    const v6 = parseIPv6(inner);
    if (!v6) return { error: `invalid IPv6 address in "${raw}"` };
    const rest = raw.slice(closeIdx + 1);
    if (rest === "") return { raw, host: v6, port: "", key: v6 };
    if (!rest.startsWith(":")) return { error: `unexpected trailing text in "${raw}"` };
    const p = parseWaypointPort(rest.slice(1));
    if (p.error) return { error: `parsing port in "${raw}": ${p.error}` };
    return { raw, host: v6, port: p.port, key: formatHostMaybePort(v6, p.port) };
  }

  if (raw.includes("[") || raw.includes("]")) {
    return { error: `invalid brackets in "${raw}"` };
  }

  let colonCount = 0;
  for (let i = 0; i < raw.length; i++) {
    if (raw.charCodeAt(i) === 58) colonCount++;
  }

  if (colonCount > 1) {
    const v6 = parseIPv6(raw);
    if (!v6) return { error: `invalid IPv6 address "${raw}"` };
    return { raw, host: v6, port: "", key: v6 };
  }

  if (colonCount === 1) {
    const idx = raw.indexOf(":");
    const h = parseWaypointHost(raw.slice(0, idx));
    if (h.error) return { error: `parsing host in "${raw}": ${h.error}` };
    const p = parseWaypointPort(raw.slice(idx + 1));
    if (p.error) return { error: `parsing port in "${raw}": ${p.error}` };
    return { raw, host: h.host, port: p.port, key: formatHostMaybePort(h.host, p.port) };
  }

  const h = parseWaypointHost(raw);
  if (h.error) return { error: `parsing host "${raw}": ${h.error}` };
  return { raw, host: h.host, port: "", key: h.host };
}

/**
 * Builds port-aware lookup maps from `{ hostname, override }` waypoint items.
 */
export function buildWaypointLookup(items) {
  const byExact = new Map();
  const byHostOnly = new Map();
  for (const item of items ?? []) {
    const hostEP = parseWaypointEndpoint(String(item?.hostname ?? ""));
    const overrideEP = parseWaypointEndpoint(String(item?.override ?? ""));
    if (hostEP.error || overrideEP.error) continue;
    if (hostEP.port) byExact.set(hostEP.key, overrideEP);
    else byHostOnly.set(hostEP.host, overrideEP);
  }
  return { byExact, byHostOnly };
}

/**
 * Resolves a target host or host:port against waypoint items or a prebuilt lookup,
 * mirroring `domain.WaypointSnapshot.Resolve` in Marasi: case-insensitive lookup,
 * exact host:port beats host-only at every hop, follows multi-hop alias chains,
 * and preserves the incoming port when an override omits `:port`.
 */
export function resolveWaypointTarget(itemsOrLookup, target) {
  const lookup = Array.isArray(itemsOrLookup)
    ? buildWaypointLookup(itemsOrLookup)
    : itemsOrLookup ?? { byExact: new Map(), byHostOnly: new Map() };
  const { byExact, byHostOnly } = lookup;
  if (!byExact.size && !byHostOnly.size) return null;

  const ep = parseWaypointEndpoint(String(target ?? "").trim());
  if (ep.error) return null;

  let curHost = ep.host;
  let curPort = ep.port;
  const maxHops = byExact.size + byHostOnly.size + 1;
  let hops = 0;
  while (hops <= maxHops) {
    const rule = (curPort ? byExact.get(formatHostMaybePort(curHost, curPort)) : undefined) ?? byHostOnly.get(curHost);
    if (!rule) return hops === 0 ? null : formatHostMaybePort(curHost, curPort);
    hops++;
    curHost = rule.host;
    if (rule.port) curPort = rule.port;
  }
  return null;
}
