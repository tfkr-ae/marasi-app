// Pure HTTP noisy-header rules, normalization, fast precompiled matching,
// and head-only line scanning for CodeMirror Text documents. Plain JS with no
// Svelte or browser dependencies so tests run directly under node.

/**
 * Default unified list of noisy request and response headers. Kept in sync
 * with `seededHiddenHeaders` in hidden_headers.go. Security-relevant headers
 * (Host, Cookie, Set-Cookie, Authorization, Origin, Referer, Content-Type,
 * Location, CORS, CSP, X-Forwarded-*, Server, X-Powered-By, and HTTP/2
 * :pseudo-headers) are intentionally excluded.
 */
export const SEEDED_HIDDEN_HEADERS = Object.freeze([
  "sec-ch-ua*",
  "sec-fetch-*",
  "accept-language",
  "accept-encoding",
  "priority",
  "upgrade-insecure-requests",
  "dnt",
  "te",
  "pragma",
  "connection",
  "keep-alive",
  "accept-ranges",
  "date",
  "etag",
  "last-modified",
  "expires",
  "age",
  "vary",
  "nel",
  "report-to",
  "reporting-endpoints",
  "alt-svc",
  "server-timing",
  "cf-ray",
  "cf-cache-status",
  "x-amz-request-id",
  "x-amz-id-2",
]);

/** Maximum number of head lines scanned in a single document. */
export const MAX_HEAD_LINES = 512;

// RFC 9110 tchar without '*' (which is only allowed as a trailing wildcard).
const HEADER_BODY_PATTERN = /^[a-z0-9!#$%&'+\-.^_`|~]+$/;

/** Normalizes one header rule: trims whitespace, lowercases, strips a trailing ':'. */
export function normalizeHeaderRule(raw) {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/:$/, "");
}

/**
 * True when `raw`, normalized, is a valid exact header name (optionally
 * prefixed with ':' for HTTP/2 pseudo-headers) or a prefix wildcard ending in
 * '*' with at least one token character before '*'.
 */
export function isValidHeaderRule(raw) {
  const value = normalizeHeaderRule(raw);
  if (!value) return false;
  let body = value.startsWith(":") ? value.slice(1) : value;
  if (body.endsWith("*")) body = body.slice(0, -1);
  return body.length > 0 && HEADER_BODY_PATTERN.test(body);
}

/** Normalizes, filters invalid entries, and deduplicates preserving order. */
export function normalizeHeaderRules(list) {
  const out = [];
  const seen = new Set();
  for (const raw of list ?? []) {
    const value = normalizeHeaderRule(raw);
    if (!isValidHeaderRule(value) || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

/**
 * Precompiles a rule list into an O(1) exact Set plus a compact prefix array
 * so per-header checks allocate nothing and run in nanoseconds.
 */
export function compileHeaderMatcher(rules) {
  const exact = new Set();
  const prefixes = [];
  const normalized = normalizeHeaderRules(rules);
  for (const rule of normalized) {
    if (rule.endsWith("*")) {
      prefixes.push(rule.slice(0, -1));
    } else {
      exact.add(rule);
    }
  }
  return Object.freeze({
    rules: Object.freeze(normalized),
    exact,
    prefixes: Object.freeze(prefixes),
    empty: exact.size === 0 && prefixes.length === 0,
  });
}

export const EMPTY_HEADER_MATCHER = compileHeaderMatcher([]);

/** True when a lowercased header name matches `matcher`. */
export function matchesHeader(matcher, lowerName) {
  if (!matcher || matcher.empty || !lowerName) return false;
  if (matcher.exact.has(lowerName)) return true;
  const { prefixes } = matcher;
  for (let i = 0; i < prefixes.length; i++) {
    if (lowerName.startsWith(prefixes[i])) return true;
  }
  return false;
}

// Same lightweight start-line checks as headParser.js: matches HTTP/1.x,
// HTTP/2 text form, and HTTP/3 status/request lines without scanning bodies.
const HTTP_RESPONSE_START = /^HTTP\/\d(?:\.\d)?(?=[ \t]|$)/;
const HTTP_REQUEST_START = /^[A-Z]+(?=[ \t])/;

function stripCR(text) {
  return text.endsWith("\r") ? text.slice(0, -1) : text;
}

/**
 * Scans only the HTTP header lines of a CodeMirror `Text` document (O(head
 * lines), never touches the body or calls `doc.toString()`).
 *
 * Returns `{ headEnd, headers }`:
 * - `headEnd`: character offset of the blank line ending the head (or the end
 *   of the last scanned line when no blank line exists yet).
 * - `headers`: array of `{ name, lowerName, from, to, startLine, endLine }`.
 */
export function scanHttpHeaderLines(doc) {
  if (!doc || doc.lines < 2) return { headEnd: 0, headers: [] };

  const firstLine = doc.line(1);
  const firstText = stripCR(firstLine.text).trimStart();
  if (!firstText || (!HTTP_RESPONSE_START.test(firstText) && !HTTP_REQUEST_START.test(firstText))) {
    return { headEnd: 0, headers: [] };
  }

  const limit = Math.min(doc.lines, MAX_HEAD_LINES);
  const headers = [];
  let headEnd = firstLine.to;

  for (let n = 2; n <= limit; n++) {
    const line = doc.line(n);
    const text = stripCR(line.text);
    if (text.length === 0) {
      headEnd = line.from;
      return { headEnd, headers };
    }
    if (text[0] === " " || text[0] === "\t") {
      if (headers.length > 0) {
        const prev = headers[headers.length - 1];
        prev.to = line.to;
        prev.endLine = n;
      }
      headEnd = line.to;
      continue;
    }
    const colon = text[0] === ":" ? text.indexOf(":", 1) : text.indexOf(":");
    if (colon > 0) {
      const name = text.slice(0, colon);
      headers.push({
        name,
        lowerName: name.toLowerCase(),
        from: line.from,
        to: line.to,
        startLine: n,
        endLine: n,
      });
    }
    headEnd = line.to;
  }

  return { headEnd, headers };
}

/**
 * Finds contiguous runs of header lines matching `matcher`. Adjacent matched
 * headers merge into a single run so a block of noisy headers collapses to one
 * inline summary bar.
 */
export function findHiddenHeaderRuns(doc, matcher) {
  if (!matcher || matcher.empty) {
    return { headEnd: 0, runs: [], hiddenCount: 0 };
  }
  const { headEnd, headers } = scanHttpHeaderLines(doc);
  if (headers.length === 0) {
    return { headEnd, runs: [], hiddenCount: 0 };
  }

  const runs = [];
  let hiddenCount = 0;

  for (let i = 0; i < headers.length; i++) {
    const header = headers[i];
    if (!matchesHeader(matcher, header.lowerName)) continue;
    hiddenCount++;
    const prev = runs.length > 0 ? runs[runs.length - 1] : null;
    if (prev && header.startLine === prev.endLine + 1) {
      prev.to = header.to;
      prev.endLine = header.endLine;
      prev.headers.push(header);
    } else {
      runs.push({
        from: header.from,
        to: header.to,
        startLine: header.startLine,
        endLine: header.endLine,
        headers: [header],
      });
    }
  }

  return { headEnd, runs, hiddenCount };
}

/**
 * Returns the HTTP header `{ name, lowerName, from, to, startLine, endLine }`
 * covering 1-based `lineNumber` in `doc`, or null when `lineNumber` is the
 * start line, in the body, or not a header line.
 */
export function headerAtLine(doc, lineNumber) {
  if (!doc || lineNumber < 2) return null;
  const { headers } = scanHttpHeaderLines(doc);
  for (let i = 0; i < headers.length; i++) {
    const header = headers[i];
    if (lineNumber >= header.startLine && lineNumber <= header.endLine) {
      return header;
    }
    if (header.startLine > lineNumber) break;
  }
  return null;
}

/**
 * Filters and validates a hidden-header rule list for Settings → Editor.
 */
export function headerRuleList(rules, find = "") {
  const normalized = normalizeHeaderRules(rules);
  const needle = find.trim().toLowerCase();
  const items = needle ? normalized.filter((rule) => rule.includes(needle)) : normalized;
  const candidate = normalizeHeaderRule(find);
  const exists = candidate !== "" && normalized.includes(candidate);
  const valid = isValidHeaderRule(candidate);
  return {
    items,
    total: normalized.length,
    shown: items.length,
    exists,
    addable: valid && !exists ? candidate : null,
    invalid: candidate !== "" && !valid,
  };
}
