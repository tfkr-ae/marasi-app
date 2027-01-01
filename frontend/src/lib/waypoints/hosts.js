// Hosts-style Waypoints parser, client-side validator, and server-error
// extractor. Validation mirrors Marasi's `domain/waypoint_hosts.go` so
// Settings → Waypoints reports the same line-numbered errors before Save as
// `PUT /waypoint/text` does on the server.
import { formatHostMaybePort, parseWaypointEndpoint } from "./endpoint.js";

export { parseWaypointEndpoint };

/** Normalizes CRLF and bare CR line endings to LF. */
export function normalizeWaypointText(text) {
  return String(text ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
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
