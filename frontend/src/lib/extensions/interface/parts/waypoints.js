// The project's hosts-style waypoints. Marasi's Lua API names the methods,
// arguments and results (`marasi rig api waypoints`).
import { filled, string } from "../arguments.js";
import { send } from "../request.js";

const READ = "waypoints:read";
const WRITE = "waypoints:write";
const MAX_HOST_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;

const toResult = (res) => ({
  items: Array.isArray(res?.items) ? res.items : [],
  text: typeof res?.text === "string" ? res.text : "",
});

const read = (mount) => send(mount, "GET", "/waypoint");

function parseIPv4(raw) {
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  const octets = [];
  for (const part of parts) {
    if (!/^[0-9]{1,3}$/.test(part)) return null;
    if (part.length > 1 && part[0] === "0") return null;
    const value = Number(part);
    if (value < 0 || value > 255) return null;
    octets.push(value);
  }
  return octets.join(".");
}

function parseIPv6Groups(side) {
  if (!side) return [];
  const parts = side.split(":");
  const groups = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i === parts.length - 1 && part.includes(".")) {
      const v4 = parseIPv4(part);
      if (!v4) return null;
      const [a, b, c, d] = v4.split(".").map(Number);
      groups.push((a << 8) | b, (c << 8) | d);
      continue;
    }
    if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
    groups.push(parseInt(part, 16));
  }
  return groups;
}

function formatIPv6(groups) {
  // Match Go's netip.Addr.String() for IPv4-mapped IPv6 addresses (::ffff:a.b.c.d).
  if (groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 && groups[4] === 0 && groups[5] === 0xffff) {
    return `::ffff:${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
  }
  let bestStart = -1;
  let bestLen = 1;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i++) {
    if (groups[i] === 0) {
      if (curStart === -1) curStart = i;
      curLen++;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }
  if (bestStart === -1) return groups.map((g) => g.toString(16)).join(":");
  const left = groups.slice(0, bestStart).map((g) => g.toString(16)).join(":");
  const right = groups.slice(bestStart + bestLen).map((g) => g.toString(16)).join(":");
  return `${left}::${right}`;
}

function parseIPv6(raw) {
  if (!raw || raw.includes("%")) return null;
  const halves = raw.split("::");
  if (halves.length > 2) return null;
  let groups;
  if (halves.length === 1) {
    groups = parseIPv6Groups(halves[0]);
    if (!groups || groups.length !== 8) return null;
  } else {
    const left = parseIPv6Groups(halves[0]);
    const right = parseIPv6Groups(halves[1]);
    if (!left || !right || left.length + right.length >= 8) return null;
    groups = [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
  }
  return formatIPv6(groups);
}

function parsePort(raw) {
  if (!raw || !/^[0-9]+$/.test(raw)) return null;
  const port = Number(raw);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) return null;
  return String(port);
}

function parseHost(raw) {
  if (!raw) return null;
  const v4 = parseIPv4(raw);
  if (v4) return v4;
  if (/^[0-9.]+$/.test(raw)) return null;
  if (raw.length > MAX_HOST_LENGTH) return null;
  const labels = raw.split(".");
  for (const label of labels) {
    if (!label.length || label.length > MAX_LABEL_LENGTH) return null;
    if (!/^[a-zA-Z0-9](?:[a-zA-Z0-9_-]*[a-zA-Z0-9])?$/.test(label)) return null;
  }
  return raw.toLowerCase();
}

function parseEndpoint(raw) {
  if (!raw || raw.includes("://") || /[/\\?#@*]/.test(raw)) return null;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return null;
  }
  if (raw.startsWith("[")) {
    const closeIdx = raw.indexOf("]");
    if (closeIdx < 0) return null;
    const host = parseIPv6(raw.slice(1, closeIdx));
    if (!host) return null;
    const rest = raw.slice(closeIdx + 1);
    if (!rest) return { host, port: "" };
    if (!rest.startsWith(":")) return null;
    const port = parsePort(rest.slice(1));
    if (!port) return null;
    return { host, port };
  }
  if (raw.includes("[") || raw.includes("]")) return null;
  const firstColon = raw.indexOf(":");
  if (firstColon === -1) {
    const host = parseHost(raw);
    return host ? { host, port: "" } : null;
  }
  if (raw.indexOf(":", firstColon + 1) !== -1) {
    const host = parseIPv6(raw);
    return host ? { host, port: "" } : null;
  }
  const host = parseHost(raw.slice(0, firstColon));
  const port = parsePort(raw.slice(firstColon + 1));
  return host && port ? { host, port } : null;
}

function formatHostMaybePort(host, port) {
  if (!port) return host;
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}

// Mirrors domain.WaypointSnapshot.Resolve in Marasi: case-insensitive lookup,
// exact host:port beats host-only at every hop, follows multi-hop alias chains,
// and preserves the incoming port when an override omits :port.
function resolveTarget(items, target) {
  const byExact = new Map();
  const byHostOnly = new Map();
  for (const item of items) {
    const hostEP = parseEndpoint(String(item?.hostname ?? ""));
    const overrideEP = parseEndpoint(String(item?.override ?? ""));
    if (!hostEP || !overrideEP) continue;
    if (hostEP.port) byExact.set(formatHostMaybePort(hostEP.host, hostEP.port), overrideEP);
    else byHostOnly.set(hostEP.host, overrideEP);
  }
  if (!byExact.size && !byHostOnly.size) return null;
  const ep = parseEndpoint(target.trim());
  if (!ep) return null;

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

export const waypoints = {
  operations: {
    "waypoints.list": { permission: READ, run: async (mount) => toResult(await read(mount)).items },
    "waypoints.text": { permission: READ, run: async (mount) => toResult(await read(mount)).text },
    "waypoints.resolve": {
      permission: READ,
      async run(mount, target) {
        const host = string(target, "target");
        const { items } = toResult(await read(mount));
        return resolveTarget(items, host);
      },
    },
    "waypoints.add": {
      permission: WRITE,
      async run(mount, hostname, override) {
        const body = { hostname: filled(hostname, "hostname"), override: filled(override, "override") };
        return toResult(await send(mount, "POST", "/waypoint", { body }));
      },
    },
    "waypoints.update": {
      permission: WRITE,
      async run(mount, hostname, override) {
        const body = { hostname: filled(hostname, "hostname"), override: filled(override, "override") };
        return toResult(await send(mount, "POST", "/waypoint/update", { body }));
      },
    },
    "waypoints.remove": {
      permission: WRITE,
      async run(mount, hostname) {
        const body = { hostname: filled(hostname, "hostname") };
        return toResult(await send(mount, "DELETE", "/waypoint", { body }));
      },
    },
    "waypoints.set_text": {
      permission: WRITE,
      async run(mount, text) {
        const body = { text: string(text, "text") };
        return toResult(await send(mount, "PUT", "/waypoint/text", { body }));
      },
    },
  },
};
