// URL context grouping for Launchpad entries: Sitemap path-segment
// normalization (matching marasi/domain/sitemap.go) and compact nested path
// tree construction. Pure, so treeRows.js and treeExpansion.js share one
// source of truth.

const HEX_UPPER = "0123456789ABCDEF";
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const DIGITS_RE = /^[0-9]+$/;
const HEX_RE = /^[0-9a-fA-F]+$/;

// Valid characters in Go's net/url validEncoded(s, encodePath): unreserved,
// sub-delims, ':', '@' and '/'.
const RAW_PATH_SAFE_CHAR = /^[A-Za-z0-9\-_.~$&+,/:;=@!'()*]$/;

// Unescaped ASCII byte codes in Go's net/url shouldEscape(c, encodePath).
const isEncodePathSafeByte = (b) =>
  (b >= 0x41 && b <= 0x5a) || // A-Z
  (b >= 0x61 && b <= 0x7a) || // a-z
  (b >= 0x30 && b <= 0x39) || // 0-9
  b === 0x2d || // -
  b === 0x5f || // _
  b === 0x2e || // .
  b === 0x7e || // ~
  b === 0x24 || // $
  b === 0x26 || // &
  b === 0x2b || // +
  b === 0x2c || // ,
  b === 0x2f || // /
  b === 0x3a || // :
  b === 0x3b || // ;
  b === 0x3d || // =
  b === 0x40; // @

const isHexChar = (ch) =>
  (ch >= "0" && ch <= "9") || (ch >= "a" && ch <= "f") || (ch >= "A" && ch <= "F");

const utf8Encoder = new TextEncoder();

function hasValidPercentEscapes(str) {
  for (let i = 0; i < str.length; i += 1) {
    if (str[i] !== "%") continue;
    if (i + 2 >= str.length || !isHexChar(str[i + 1]) || !isHexChar(str[i + 2])) return false;
    i += 2;
  }
  return true;
}

function isValidRawPath(str) {
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === "%") {
      if (i + 2 >= str.length || !isHexChar(str[i + 1]) || !isHexChar(str[i + 2])) return false;
      i += 2;
      continue;
    }
    if (!RAW_PATH_SAFE_CHAR.test(ch)) return false;
  }
  return true;
}

function escapeBytesForPath(bytes) {
  let out = "";
  for (const b of bytes) {
    if (isEncodePathSafeByte(b)) {
      out += String.fromCharCode(b);
    } else {
      out += `%${HEX_UPPER[b >> 4]}${HEX_UPPER[b & 0x0f]}`;
    }
  }
  return out;
}

// Decodes %XX sequences into raw bytes (matching Go's url.PathUnescape).
// Caller has already verified hasValidPercentEscapes(str).
function unescapeToBytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i += 1) {
    if (str[i] === "%") {
      bytes.push(parseInt(str.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = str.codePointAt(i);
      if (code < 0x80) {
        bytes.push(code);
      } else {
        const ch = String.fromCodePoint(code);
        for (const b of utf8Encoder.encode(ch)) bytes.push(b);
        if (code > 0xffff) i += 1;
      }
    }
  }
  return bytes;
}

// Mirrors Go's url.URL{Path, RawPath}.EscapedPath() after PathUnescape check.
function escapedPath(raw) {
  if (isValidRawPath(raw)) return raw;
  if (hasValidPercentEscapes(raw)) return escapeBytesForPath(unescapeToBytes(raw));
  return escapeBytesForPath(utf8Encoder.encode(raw));
}

// Unescapes a segment to ASCII for placeholder matching; returns null when any
// decoded byte is non-ASCII (which can never match UUID, int, or hex hash).
function unescapeSegmentAscii(segment) {
  let out = "";
  for (let i = 0; i < segment.length; i += 1) {
    if (segment[i] === "%") {
      if (i + 2 >= segment.length || !isHexChar(segment[i + 1]) || !isHexChar(segment[i + 2])) {
        return segment;
      }
      const byte = parseInt(segment.slice(i + 1, i + 3), 16);
      if (byte >= 0x80) return null;
      out += String.fromCharCode(byte);
      i += 2;
    } else {
      out += segment[i];
    }
  }
  return out;
}

function placeholder(segment) {
  const value = unescapeSegmentAscii(segment);
  if (value !== null) {
    if (value.length === 36 && UUID_RE.test(value)) return "{uuid}";
    if (DIGITS_RE.test(value)) return "{int}";
    if ((value.length === 32 || value.length === 40 || value.length === 64) && HEX_RE.test(value)) return "{hash}";
  }
  return segment;
}

/**
 * Splits a stored request path into Marasi Sitemap segments (matching
 * `domain.SitemapPath` in marasi/domain/sitemap.go):
 *   - Strips query string at the first `?`.
 *   - Escapes literal `{` and `}` to `%7B` and `%7D`.
 *   - Splits on `/` in escaped form so `%2F` stays inside its segment.
 *   - Drops empty segments.
 *   - Collapses segments unescaping to UUIDs, decimal digits, or 32/40/64-char
 *     hex into `{uuid}`, `{int}`, and `{hash}`.
 *
 * Returns `null` when the entry has no path (empty/blank raw launch), or `[]`
 * for the root path `/`.
 */
export function sitemapSegments(path) {
  if (typeof path !== "string") return null;
  const q = path.indexOf("?");
  const withoutQuery = q >= 0 ? path.slice(0, q) : path;
  if (withoutQuery.trim() === "") return null;
  const bracesEscaped = withoutQuery.replaceAll("{", "%7B").replaceAll("}", "%7D");
  const escaped = escapedPath(bracesEscaped);
  const segments = [];
  for (const segment of escaped.split("/")) {
    if (segment !== "") segments.push(placeholder(segment));
  }
  return segments;
}

const normalizedHost = (entry) => (typeof entry?.Host === "string" ? entry.Host.trim().toLowerCase() : "");

// Alphabetical case-insensitive order, deterministic tie-break, `no path` last.
function compareNodes(a, b) {
  if (a.isNoPath !== b.isNoPath) return a.isNoPath ? 1 : -1;
  const la = a.label.toLowerCase();
  const lb = b.label.toLowerCase();
  if (la !== lb) return la < lb ? -1 : 1;
  return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
}

function collapseTrieNode(node, parentSegments, launchpadId, hostPrefix) {
  const segments = [node.segment];
  let directEntries = node.directEntries;
  let childMap = node.children;
  while (directEntries.length === 0 && childMap.size === 1) {
    const [next] = childMap.values();
    segments.push(next.segment);
    directEntries = next.directEntries;
    childMap = next.children;
  }
  const fullSegments = [...parentSegments, ...segments];
  const children = [...childMap.values()]
    .map((child) => collapseTrieNode(child, fullSegments, launchpadId, hostPrefix))
    .sort(compareNodes);
  const key = hostPrefix ? `${hostPrefix}/${fullSegments.join("/")}` : `/${fullSegments.join("/")}`;
  const count = directEntries.length + children.reduce((sum, child) => sum + child.count, 0);
  return {
    id: `${launchpadId}:url:${key}`,
    key,
    label: `/${segments.join("/")}`,
    isNoPath: false,
    directEntries,
    children,
    count,
  };
}

function buildPathForest(launchpadId, rows, hostPrefix = "") {
  const rootEntries = [];
  const noPathEntries = [];
  const trieChildren = new Map();

  for (const row of rows) {
    const segments = sitemapSegments(row.entry.Path);
    if (segments === null) {
      noPathEntries.push(row);
      continue;
    }
    if (segments.length === 0) {
      rootEntries.push(row);
      continue;
    }
    let children = trieChildren;
    let node = null;
    for (const segment of segments) {
      if (!children.has(segment)) {
        children.set(segment, { segment, directEntries: [], children: new Map() });
      }
      node = children.get(segment);
      children = node.children;
    }
    node.directEntries.push(row);
  }

  const nodes = [...trieChildren.values()].map((child) =>
    collapseTrieNode(child, [], launchpadId, hostPrefix),
  );
  if (rootEntries.length) {
    const key = hostPrefix ? `${hostPrefix}/` : "/";
    nodes.push({
      id: `${launchpadId}:url:${key}`,
      key,
      label: "/",
      isNoPath: false,
      directEntries: rootEntries,
      children: [],
      count: rootEntries.length,
    });
  }
  if (noPathEntries.length) {
    const key = hostPrefix ? `${hostPrefix}/no path` : "no path";
    nodes.push({
      id: `${launchpadId}:url:${key}`,
      key,
      label: "no path",
      isNoPath: true,
      directEntries: noPathEntries,
      children: [],
      count: noPathEntries.length,
    });
  }
  return nodes.sort(compareNodes);
}

/**
 * Builds the compact, sorted URL context forest for one launchpad's indexed
 * entry rows (`{ kind: "entry", entry, index }`). Omits the host level when
 * entries hit <= 1 distinct lowercased non-empty host; includes top-level host
 * folders when > 1 host is hit.
 */
export function buildUrlContextForest(launchpadId, rows) {
  if (!rows.length) return [];
  const hosts = new Set();
  for (const row of rows) {
    const host = normalizedHost(row.entry);
    if (host) hosts.add(host);
  }
  if (hosts.size <= 1) {
    return buildPathForest(launchpadId, rows);
  }

  const byHost = new Map();
  const hostless = [];
  for (const row of rows) {
    const host = normalizedHost(row.entry);
    if (!host) {
      hostless.push(row);
      continue;
    }
    if (!byHost.has(host)) byHost.set(host, []);
    byHost.get(host).push(row);
  }

  const nodes = [];
  for (const [host, hostRows] of byHost.entries()) {
    nodes.push({
      id: `${launchpadId}:url:${host}`,
      key: host,
      label: host,
      isNoPath: false,
      directEntries: [],
      children: buildPathForest(launchpadId, hostRows, host),
      count: hostRows.length,
    });
  }
  if (hostless.length) {
    nodes.push(...buildPathForest(launchpadId, hostless));
  }
  return nodes.sort(compareNodes);
}

/** Every folder ID in a URL context forest, outermost first. */
export function collectUrlFolderIds(nodes, out = []) {
  for (const node of nodes) {
    out.push(node.id);
    if (node.children.length) collectUrlFolderIds(node.children, out);
  }
  return out;
}

/**
 * Ancestor folder IDs leading to `entryId` in a URL context forest, outermost
 * first. Empty when `entryId` is not present.
 */
export function findUrlAncestorIds(nodes, entryId) {
  for (const node of nodes) {
    if (node.directEntries.some((row) => row.entry.ID === entryId)) {
      return [node.id];
    }
    if (node.children.length) {
      const nested = findUrlAncestorIds(node.children, entryId);
      if (nested.length) return [node.id, ...nested];
    }
  }
  return [];
}
