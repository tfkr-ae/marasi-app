// Binary-safe HTTP/1.1 & HTTP/2 text-form response head/body splitter and
// HTML charset decoder. Operates directly on Uint8Array so binary image/video/
// audio and compressed bodies are never corrupted by UTF-8 decoding.
import { parseMediaType } from "../httpHighlight/resolveBody.js";

const CR = 0x0d;
const LF = 0x0a;
const latin1Decoder = new TextDecoder("latin1");
const utf8Decoder = new TextDecoder("utf-8", { fatal: false });
const STATUS_LINE_RE = /^HTTP\/(?:1\.[01]|2(?:\.0)?|3)\s+(\d{3})(?:\s|$)/i;

/**
 * Checks whether the first line of `bytes` is an HTTP response status line
 * before scanning multi-megabyte headerless binary payloads for `\r\n\r\n`.
 */
function matchInitialStatusLine(bytes) {
  const probe = bytes.subarray(0, Math.min(bytes.length, 256));
  const lf = probe.indexOf(LF);
  const firstLine = latin1Decoder.decode(lf < 0 ? probe : probe.subarray(0, lf)).trim();
  return STATUS_LINE_RE.exec(firstLine);
}

/**
 * Finds the first header/body boundary in raw HTTP bytes: `\r\n\r\n`,
 * falling back to `\n\n` (for LF-only responses or Checkpoint edits).
 * Uses native Uint8Array.indexOf(LF) to jump directly between line endings.
 * Returns `{ headEnd, bodyStart }`, or `{ headEnd: bytes.length, bodyStart: bytes.length }`
 * when no delimiter is present.
 */
function findHeaderBodySplit(bytes) {
  const len = bytes.length;
  let lfOnly = -1;
  let pos = 0;
  while (pos < len) {
    const lf = bytes.indexOf(LF, pos);
    if (lf < 0) break;
    if (lf > 0 && bytes[lf - 1] === CR && lf + 2 < len && bytes[lf + 1] === CR && bytes[lf + 2] === LF) {
      return { headEnd: lf - 1, bodyStart: lf + 3 };
    }
    if (lfOnly < 0 && lf + 1 < len && bytes[lf + 1] === LF) {
      lfOnly = lf;
    }
    pos = lf + 1;
  }
  if (lfOnly >= 0) {
    return { headEnd: lfOnly, bodyStart: lfOnly + 2 };
  }
  return { headEnd: len, bodyStart: len };
}

function parseCharset(contentTypeHeader) {
  if (!contentTypeHeader) return "";
  const match = /;\s*charset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;\s]+))/i.exec(contentTypeHeader);
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
}

/**
 * Splits raw HTTP response bytes into parsed metadata and a zero-copy
 * `bodyBytes` subarray. Handles both HTTP/1.1 (`HTTP/1.1 200 OK`) and
 * Marasi's HTTP/2 text form (`HTTP/2 200` + `:pseudo-headers`).
 */
export function parseRawResponse(rawBytes, { fallbackContentType = "", fallbackStatusCode = 0 } = {}) {
  if (!(rawBytes instanceof Uint8Array) || rawBytes.length === 0) {
    return {
      statusCode: Number(fallbackStatusCode) || 0,
      contentType: parseMediaType(fallbackContentType),
      charset: parseCharset(fallbackContentType),
      contentEncodings: [],
      headers: [],
      bodyBytes: new Uint8Array(0),
      hasHead: false,
    };
  }

  // Verify the first line is an HTTP response status line before scanning the
  // full payload, so multi-megabyte headerless binary responses skip scanning.
  const statusMatch = matchInitialStatusLine(rawBytes);
  if (!statusMatch) {
    // Headerless payload: treat entire bytes as body with fallback metadata.
    return {
      statusCode: Number(fallbackStatusCode) || 0,
      contentType: parseMediaType(fallbackContentType),
      charset: parseCharset(fallbackContentType),
      contentEncodings: [],
      headers: [],
      bodyBytes: rawBytes,
      hasHead: false,
    };
  }

  const { headEnd, bodyStart } = findHeaderBodySplit(rawBytes);
  const headText = latin1Decoder.decode(rawBytes.subarray(0, headEnd));
  const lines = headText.split(/\r?\n/);

  let statusCode = Number(statusMatch[1]) || Number(fallbackStatusCode) || 0;
  let contentTypeHeader = "";
  const contentEncodings = [];
  const headers = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    // Skip HTTP/2 pseudo-headers (`:status: 200`, etc.) except reading :status if needed.
    if (line.startsWith(":")) {
      const pseudoMatch = /^:status\s*:\s*(\d{3})/i.exec(line);
      if (pseudoMatch && !statusCode) statusCode = Number(pseudoMatch[1]);
      continue;
    }
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim();
    const lower = name.toLowerCase();
    const value = line.slice(colon + 1).trim();
    headers.push([lower, value]);

    if (lower === "content-type" && !contentTypeHeader) {
      contentTypeHeader = value;
    } else if (lower === "content-encoding") {
      for (const part of value.split(",")) {
        const coding = part.trim().toLowerCase();
        if (coding && coding !== "identity") {
          contentEncodings.push(coding);
        }
      }
    }
  }

  const effectiveContentType = contentTypeHeader || fallbackContentType;
  const bodyBytes = bodyStart < rawBytes.length ? rawBytes.subarray(bodyStart) : new Uint8Array(0);

  return {
    statusCode,
    contentType: parseMediaType(effectiveContentType),
    charset: parseCharset(effectiveContentType),
    contentEncodings,
    headers,
    bodyBytes,
    hasHead: true,
  };
}

function sniffHtmlMetaCharset(bytes) {
  const sample = latin1Decoder.decode(bytes.subarray(0, Math.min(bytes.length, 1024)));
  const direct = /<meta\b[^>]*\bcharset\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'/>]+))/i.exec(sample);
  if (direct) return (direct[1] ?? direct[2] ?? direct[3] ?? "").trim();
  const equiv = /<meta\b[^>]*\bhttp-equiv\s*=\s*["']?content-type["']?[^>]*\bcontent\s*=\s*["']([^"']+)["']/i.exec(sample);
  if (equiv) return parseCharset(equiv[1]);
  return "";
}

/**
 * Decodes HTML bytes honoring explicit `charset`, falling back to `<meta charset>`
 * sniffing in the first 1024 ASCII bytes and then UTF-8.
 */
export function decodeHtmlText(bytes, { charset = "" } = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return "";
  const label = (charset || sniffHtmlMetaCharset(bytes) || "utf-8").trim();
  if (label.toLowerCase() === "utf-8" || label.toLowerCase() === "utf8") {
    return utf8Decoder.decode(bytes);
  }
  try {
    return new TextDecoder(label, { fatal: false }).decode(bytes);
  } catch {
    return utf8Decoder.decode(bytes);
  }
}
