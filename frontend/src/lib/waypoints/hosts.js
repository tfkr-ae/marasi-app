// Hosts-style Waypoints parser, client-side validator, server-error extractor,
// and CodeMirror StreamLanguage syntax highlighter. Validation mirrors Marasi's
// `domain/waypoint_hosts.go` so Settings → Waypoints reports the same
// line-numbered errors before Save as `PUT /waypoint/text` does on the server.
import { StreamLanguage } from "@codemirror/language";

const MAX_HOST_LENGTH = 253;
const MAX_LABEL_LENGTH = 63;

/** Normalizes CRLF and bare CR line endings to LF. */
export function normalizeWaypointText(text) {
  return String(text ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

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
 */
function parseIPv6(raw) {
  if (!raw || raw.includes("%")) return null;
  const doubleColon = raw.indexOf("::");
  if (doubleColon !== -1 && raw.indexOf("::", doubleColon + 1) !== -1) return null;

  const parseGroups = (segment) => {
    if (segment === "") return [];
    const tokens = segment.split(":");
    const groups = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes(".")) {
        // Embedded IPv4 must be the final token.
        if (i !== tokens.length - 1) return null;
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
    const left = parseGroups(raw.slice(0, doubleColon));
    const right = parseGroups(raw.slice(doubleColon + 2));
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...new Array(missing).fill(0), ...right];
  } else {
    groups = parseGroups(raw);
    if (!groups || groups.length !== 8) return null;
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

  const hex = groups.map((g) => g.toString(16));
  if (bestStart === -1) return hex.join(":");
  const before = hex.slice(0, bestStart).join(":");
  const after = hex.slice(bestStart + bestLen).join(":");
  return `${before}::${after}`;
}

function formatHostMaybePort(host, port) {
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

function splitHostsCodeTokens(line) {
  const hash = line.indexOf("#");
  const code = hash >= 0 ? line.slice(0, hash) : line;
  const tokens = [];
  let i = 0;
  while (i < code.length) {
    while (i < code.length && (code[i] === " " || code[i] === "\t")) i++;
    if (i >= code.length) break;
    const start = i;
    while (i < code.length && code[i] !== " " && code[i] !== "\t") i++;
    tokens.push(code.slice(start, i));
  }
  return tokens;
}

function canonicalCycleSignature(cycle) {
  if (cycle.length <= 1) return "";
  const ring = cycle.slice(0, -1).map((n) => formatHostMaybePort(n.host, n.port));
  let best = 0;
  for (let i = 1; i < ring.length; i++) {
    if (ring[i] < ring[best]) best = i;
  }
  return [...ring.slice(best), ...ring.slice(0, best)].join("->");
}

function detectWaypointCycles(byExact, byHostOnly, rules) {
  const lookupHop = (host, port) => {
    if (port) {
      const exact = byExact.get(formatHostMaybePort(host, port));
      if (exact) return exact;
    }
    return byHostOnly.get(host) ?? null;
  };

  const errs = [];
  const reported = new Set();

  for (const start of rules) {
    let cur = { host: start.hostname.host, port: start.hostname.port };
    const visitedAt = new Map();
    const path = [];
    const ruleLines = [];

    for (;;) {
      const nodeKey = `${cur.host}\0${cur.port}`;
      if (visitedAt.has(nodeKey)) {
        const idx = visitedAt.get(nodeKey);
        const cycleNodes = [...path.slice(idx), cur];
        const cycleLines = [...new Set(ruleLines.slice(idx))].sort((a, b) => a - b);
        const sig = canonicalCycleSignature(cycleNodes);
        if (!reported.has(sig)) {
          reported.add(sig);
          const chainNames = cycleNodes.map((n) => formatHostMaybePort(n.host, n.port));
          const reportLine = cycleLines[cycleLines.length - 1];
          let message;
          if (
            cycleNodes.length === 2 &&
            cycleNodes[0].host === cycleNodes[1].host &&
            cycleNodes[0].port === cycleNodes[1].port
          ) {
            message = `waypoint self-loop detected: ${chainNames[0]} -> ${chainNames[1]}`;
          } else if (cycleLines.length === 1) {
            message = `waypoint cycle detected: ${chainNames.join(" -> ")}`;
          } else {
            message = `waypoint cycle detected: ${chainNames.join(" -> ")} (lines ${cycleLines.join(", ")})`;
          }
          errs.push({ line: reportLine, message });
        }
        break;
      }

      const rule = lookupHop(cur.host, cur.port);
      if (!rule) break;
      visitedAt.set(nodeKey, path.length);
      path.push(cur);
      ruleLines.push(rule.line);

      cur = {
        host: rule.override.host,
        port: rule.override.port || cur.port,
      };
    }
  }

  errs.sort((a, b) => a.line - b.line || (a.message < b.message ? -1 : a.message > b.message ? 1 : 0));
  return errs;
}

/**
 * Validates hosts-style waypoints text identically to Marasi's
 * `domain.CompileWaypoints`, returning `{ valid, normalized, items, errors }`.
 */
export function validateWaypointsText(text) {
  const normalized = normalizeWaypointText(text);
  const lines = normalized.split("\n");

  const errors = [];
  const rules = [];
  const seen = new Map();
  const byExact = new Map();
  const byHostOnly = new Map();

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const tokens = splitHostsCodeTokens(lines[i]);
    if (tokens.length === 0) continue;
    if (tokens.length < 2) {
      errors.push({
        line: lineNum,
        message: `expected "<override> <hostname> [hostname...]", got only "${tokens[0]}"`,
      });
      continue;
    }

    const overrideEP = parseWaypointEndpoint(tokens[0]);
    if (overrideEP.error) {
      errors.push({
        line: lineNum,
        message: `invalid override "${tokens[0]}": ${overrideEP.error}`,
      });
      continue;
    }

    for (let j = 1; j < tokens.length; j++) {
      const hostRaw = tokens[j];
      const hostEP = parseWaypointEndpoint(hostRaw);
      if (hostEP.error) {
        errors.push({
          line: lineNum,
          message: `invalid hostname "${hostRaw}": ${hostEP.error}`,
        });
        continue;
      }

      if (seen.has(hostEP.key)) {
        const firstLine = seen.get(hostEP.key);
        const message =
          firstLine === lineNum
            ? `duplicate waypoint "${hostRaw}" on line ${lineNum}`
            : `duplicate waypoint "${hostRaw}" (first defined on line ${firstLine})`;
        errors.push({ line: lineNum, message });
        continue;
      }

      seen.set(hostEP.key, lineNum);
      const rule = { line: lineNum, hostname: hostEP, override: overrideEP };
      rules.push(rule);
      if (hostEP.port) byExact.set(hostEP.key, rule);
      else byHostOnly.set(hostEP.key, rule);
    }
  }

  if (errors.length > 0) {
    return { valid: false, normalized, items: [], errors };
  }

  const cycleErrors = detectWaypointCycles(byExact, byHostOnly, rules);
  if (cycleErrors.length > 0) {
    return { valid: false, normalized, items: [], errors: cycleErrors };
  }

  const items = rules
    .map((rule) => ({ hostname: rule.hostname.raw, override: rule.override.raw }))
    .sort((a, b) => {
      const al = a.hostname.toLowerCase();
      const bl = b.hostname.toLowerCase();
      if (al !== bl) return al < bl ? -1 : 1;
      return a.hostname < b.hostname ? -1 : a.hostname > b.hostname ? 1 : 0;
    });

  return { valid: true, normalized, items, errors: [] };
}

/**
 * Extracts structured `{ line, message }` validation errors from a
 * `PUT /waypoint/text` 400 `invalid_waypoint_request` ServiceError.
 */
export function parseServerWaypointErrors(err) {
  const list = err?.body?.errors;
  if (!Array.isArray(list) || list.length === 0) return [];
  return list
    .filter((entry) => entry && typeof entry.message === "string")
    .map((entry) => ({
      line: Number.isInteger(entry.line) && entry.line > 0 ? entry.line : 0,
      message: entry.message,
    }));
}

/**
 * CodeMirror StreamLanguage highlighting `/etc/hosts`-style Waypoint lines:
 * `#` full-line and inline comments, first active token (`<override>`) in one
 * highlight style, and subsequent hostname tokens (`<hostname>...`) in another.
 */
export const hostsMode = {
  name: "hosts",
  startState: () => ({ column: 0 }),
  token(stream, state) {
    if (stream.sol()) state.column = 0;
    if (stream.eatSpace()) return null;
    if (stream.peek() === "#") {
      stream.skipToEnd();
      return "comment";
    }
    // Consume one whitespace-delimited token stopping before `#` comments.
    stream.eatWhile((ch) => ch !== " " && ch !== "\t" && ch !== "#");
    const col = state.column++;
    return col === 0 ? "number" : "string";
  },
};

export const hostsLanguage = StreamLanguage.define(hostsMode);
