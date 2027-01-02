// Pure-JS Armory parameter detection, payload position parsing, and
// CodeMirror change-spec builders. No DOM imports, so `node --test` runs it directly.

import {
  ACTION,
  MARKER,
  findClosingMarker,
  isEscape,
  readEscapes,
  templatePieces,
} from "../httpHighlight/armoryMarkers.js";
import {
  formatFromContentType,
  parseMediaType,
  resolveBodyFormat,
} from "../httpHighlight/resolveBody.js";
import { isMessageFraming } from "../httpHighlight/framedBodyParser.js";

const PAYLOAD_ACTION = /^\{\{(?:-\s)?\s*\.Payload\s+(\d+)\s+("(?:[^"\\\n]|\\.)*"|`[^`]*`)/;

const STRUCTURAL_HEADERS = new Set([
  "host",
  "content-length",
  "content-type",
  "connection",
  "transfer-encoding",
  "accept-encoding",
  "keep-alive",
  "upgrade",
  "te",
  "trailer",
  "cookie",
]);

const CATEGORY_ORDER = [
  "query-values",
  "query-keys",
  "path",
  "cookie-values",
  "header-values",
  "form-values",
  "form-keys",
  "json-values",
  "json-keys",
  "multipart-values",
  "xml-values",
  "xml-attrs",
  "proto-values",
];

function decodeGoString(literal) {
  if (literal.startsWith("`")) return literal.slice(1, -1);
  try {
    return JSON.parse(literal);
  } catch {
    return literal.slice(1, -1);
  }
}

function parsePositionOccurrences(text) {
  if (!text) return { positions: [], occurrences: [] };
  const pieces = templatePieces(text);
  const markers = [];
  const explicit = [];

  for (const p of pieces) {
    if (p.open) continue;
    if (p.kind === MARKER) {
      const closeEnd = findClosingMarker(text, p.from + 2);
      if (closeEnd < 0) continue;
      const innerFrom = p.from + 2;
      const innerTo = closeEnd - 2;
      const rawFallback = text.slice(innerFrom, innerTo);
      const chain = text.slice(closeEnd, p.to);
      markers.push({
        kind: "marker",
        from: p.from,
        to: p.to,
        innerFrom,
        innerTo,
        fallback: readEscapes(rawFallback),
        rawFallback,
        chain,
      });
    } else if (p.kind === ACTION) {
      const slice = readEscapes(text.slice(p.from, p.to));
      const match = PAYLOAD_ACTION.exec(slice);
      if (match) {
        const fallback = decodeGoString(match[2]);
        explicit.push({
          kind: "action",
          index: Number(match[1]),
          from: p.from,
          to: p.to,
          innerFrom: p.from,
          innerTo: p.to,
          fallback,
          rawFallback: fallback,
          chain: "",
        });
      }
    }
  }

  // Marasi numbers `@@...@@` sequentially from 0 in template order.
  const numberedMarkers = markers.map((m, index) => ({ ...m, index }));
  if (explicit.length === 0) {
    return { positions: numberedMarkers, occurrences: numberedMarkers };
  }
  const byIdx = new Map();
  for (const m of numberedMarkers) byIdx.set(m.index, m);
  for (const e of explicit) {
    if (!byIdx.has(e.index)) byIdx.set(e.index, e);
  }
  const positions = [...byIdx.values()].sort((a, b) => a.index - b.index);
  const occurrences = [...numberedMarkers, ...explicit].sort((a, b) => a.from - b.from);
  return { positions, occurrences };
}

/**
 * Parses all active payload positions (`@@...@@` markers with optional `.fn()`
 * chains and explicit `{{.Payload N "fallback"}}` actions), numbered 0-based.
 * Unclosed markers/actions and escaped `\@` sequences are ignored.
 */
export function parsePositions(text) {
  return parsePositionOccurrences(text).positions;
}

function splitHttpTemplate(text) {
  const lines = [];
  let pos = 0;
  let bodyStart = -1;
  while (pos <= text.length) {
    const nl = text.indexOf("\n", pos);
    const lineEnd = nl >= 0 ? nl : text.length;
    const rawLine = text.slice(pos, lineEnd);
    const content = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (content.length === 0) {
      bodyStart = nl >= 0 ? nl + 1 : text.length;
      break;
    }
    lines.push({ content, from: pos, to: pos + content.length });
    if (nl < 0) break;
    pos = nl + 1;
  }
  return { lines, bodyStart };
}

/**
 * Produces a marker-stripped plain view of `text` with exact character maps
 * back to raw `text` offsets, plus zero-width anchors for empty markers (`@@@@`).
 */
function stripMarkersWithMap(text, positions) {
  const byOffset = [...positions].sort((a, b) => a.from - b.from);
  if (byOffset.length === 0) {
    return {
      plain: text,
      toRawStart: (i) => i,
      toRawEnd: (i) => i,
      emptyAt: new Map(),
    };
  }
  const chunks = [];
  const mapStart = [];
  const mapEnd = [];
  const emptyAt = new Map();
  let plainLen = 0;
  let rawPos = 0;

  for (const p of byOffset) {
    if (p.from < rawPos) continue;
    for (let i = rawPos; i < p.from; i++) {
      chunks.push(text[i]);
      mapStart.push(i);
      mapEnd.push(i + 1);
      plainLen++;
    }
    const inner = p.kind === "marker" ? p.rawFallback : p.fallback;
    if (inner.length === 0) {
      emptyAt.set(plainLen, p);
    } else if (p.kind === "marker") {
      for (let i = 0; i < inner.length; i++) {
        chunks.push(inner[i]);
        mapStart.push(p.innerFrom + i);
        mapEnd.push(p.innerFrom + i + 1);
        plainLen++;
      }
    } else {
      for (let i = 0; i < inner.length; i++) {
        chunks.push(inner[i]);
        mapStart.push(p.from);
        mapEnd.push(p.to);
        plainLen++;
      }
    }
    rawPos = p.to;
  }
  for (let i = rawPos; i < text.length; i++) {
    chunks.push(text[i]);
    mapStart.push(i);
    mapEnd.push(i + 1);
    plainLen++;
  }

  const toRawStart = (i) => (i < mapStart.length ? mapStart[i] : text.length);
  const toRawEnd = (i) => (i > 0 && i - 1 < mapEnd.length ? mapEnd[i - 1] : toRawStart(i));
  return { plain: chunks.join(""), toRawStart, toRawEnd, emptyAt };
}

function findOverlappingPosition(positions, rawFrom, rawTo) {
  for (const p of positions) {
    if (p.innerFrom === rawFrom && p.innerTo === rawTo) return p;
    if (rawFrom < rawTo && p.from < rawTo && p.to > rawFrom) return p;
    if (rawFrom === rawTo && p.from < rawFrom && rawFrom < p.to) return p;
  }
  return null;
}

function shortLocationPrefix(cat) {
  switch (cat) {
    case "query-values":
    case "query-keys":
      return "query";
    case "path":
      return "path";
    case "cookie-values":
      return "cookie";
    case "header-values":
      return "header";
    case "form-values":
    case "form-keys":
      return "form";
    case "json-values":
    case "json-keys":
      return "json";
    case "multipart-values":
      return "part";
    case "xml-values":
    case "xml-attrs":
      return "xml";
    case "proto-values":
      return "proto";
    default:
      return "";
  }
}

function pathSegmentStart(pathPart) {
  if (pathPart === "*") return pathPart.length;
  const scheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.exec(pathPart);
  if (!scheme) return 0;
  const slash = pathPart.indexOf("/", scheme[0].length);
  return slash >= 0 ? slash : pathPart.length;
}

/**
 * Inspects an Armory template's HTTP head and body to discover parameter
 * categories dynamically and enrich active payload positions with location labels.
 */
export function analyzeTemplate(text, framing = "") {
  const source = text || "";
  const { positions, occurrences } = parsePositionOccurrences(source);
  const { plain, toRawStart, toRawEnd, emptyAt } = stripMarkersWithMap(source, occurrences);
  const { lines, bodyStart } = splitHttpTemplate(plain);

  const buckets = new Map();
  const add = (category, categoryLabel, group, isValue, item) => {
    if (!buckets.has(category)) {
      buckets.set(category, { id: category, label: categoryLabel, group, isValue, items: [] });
    }
    const bucket = buckets.get(category);
    const isEmpty = item.plainFrom === item.plainTo;
    const emptyHit = isEmpty ? emptyAt.get(item.plainFrom) ?? null : null;
    const rawFrom = emptyHit ? emptyHit.innerFrom : toRawStart(item.plainFrom);
    const rawTo = emptyHit
      ? emptyHit.innerTo
      : isEmpty
        ? rawFrom
        : toRawEnd(item.plainTo);
    const existing = emptyHit ?? findOverlappingPosition(occurrences, rawFrom, rawTo);
    bucket.items.push({
      id: `${category}:${bucket.items.length}:${item.name}`,
      category,
      categoryLabel,
      name: item.name,
      value: item.value,
      from: existing ? existing.from : rawFrom,
      to: existing ? existing.to : rawTo,
      rawFrom,
      rawTo,
      marked: Boolean(existing),
      marker: existing,
      positionIndex: existing ? existing.index : null,
    });
  };

  let contentType = "";

  // 1. Request line: path segments & query keys/values
  if (lines.length > 0) {
    const reqLine = lines[0];
    const parts = /^([A-Z]+)[ \t]+(\S+)/.exec(reqLine.content);
    if (parts) {
      const targetRelStart = reqLine.content.indexOf(parts[2], parts[1].length);
      const targetFrom = reqLine.from + targetRelStart;
      const target = parts[2];
      const qIdx = target.indexOf("?");
      const pathPart = qIdx >= 0 ? target.slice(0, qIdx) : target;
      const queryPart = qIdx >= 0 ? target.slice(qIdx + 1) : "";

      let segStart = pathSegmentStart(pathPart);
      for (let i = segStart; i <= pathPart.length; i++) {
        if (i === pathPart.length || pathPart[i] === "/") {
          if (i > segStart) {
            const seg = pathPart.slice(segStart, i);
            add("path", "Path segments", "Request line", false, {
              name: `/${seg}`,
              value: seg,
              plainFrom: targetFrom + segStart,
              plainTo: targetFrom + i,
            });
          }
          segStart = i + 1;
        }
      }

      if (qIdx >= 0 && queryPart.length > 0) {
        const qBase = targetFrom + qIdx + 1;
        let i = 0;
        while (i <= queryPart.length) {
          const amp = queryPart.indexOf("&", i);
          const end = amp >= 0 ? amp : queryPart.length;
          if (end > i) {
            const seg = queryPart.slice(i, end);
            const eq = seg.indexOf("=");
            if (eq >= 0) {
              const key = seg.slice(0, eq);
              const val = seg.slice(eq + 1);
              if (key.length > 0) {
                add("query-keys", "Query keys", "Request line", false, {
                  name: key,
                  value: key,
                  plainFrom: qBase + i,
                  plainTo: qBase + i + eq,
                });
              }
              add("query-values", "Query values", "Request line", true, {
                name: key || `(param ${i})`,
                value: val,
                plainFrom: qBase + i + eq + 1,
                plainTo: qBase + end,
              });
            } else {
              add("query-keys", "Query keys", "Request line", false, {
                name: seg,
                value: seg,
                plainFrom: qBase + i,
                plainTo: qBase + end,
              });
            }
          }
          if (amp < 0) break;
          i = amp + 1;
        }
      }
    }
  }

  // 2. Headers & Cookies
  for (let l = 1; l < lines.length; l++) {
    const line = lines[l];
    const colon = line.content.startsWith(":")
      ? line.content.indexOf(":", 1)
      : line.content.indexOf(":");
    if (colon <= 0) continue;
    const headerName = line.content.slice(0, colon).trim();
    const lower = headerName.toLowerCase();
    let valStart = colon + 1;
    while (valStart < line.content.length && (line.content[valStart] === " " || line.content[valStart] === "\t")) {
      valStart++;
    }
    const headerVal = line.content.slice(valStart);
    if (lower === "content-type" && !contentType) {
      contentType = headerVal.trim();
    }
    if (lower === "cookie") {
      let cPos = valStart;
      while (cPos < line.content.length) {
        const semi = line.content.indexOf(";", cPos);
        const cEnd = semi >= 0 ? semi : line.content.length;
        let trimStart = cPos;
        while (trimStart < cEnd && (line.content[trimStart] === " " || line.content[trimStart] === "\t")) trimStart++;
        let trimEnd = cEnd;
        while (trimEnd > trimStart && (line.content[trimEnd - 1] === " " || line.content[trimEnd - 1] === "\t")) trimEnd--;
        if (trimEnd > trimStart) {
          const piece = line.content.slice(trimStart, trimEnd);
          const eq = piece.indexOf("=");
          if (eq >= 0) {
            const cName = piece.slice(0, eq).trim();
            const cVal = piece.slice(eq + 1);
            add("cookie-values", "Cookie values", "Headers", true, {
              name: cName,
              value: cVal,
              plainFrom: line.from + trimStart + eq + 1,
              plainTo: line.from + trimEnd,
            });
          }
        }
        if (semi < 0) break;
        cPos = semi + 1;
      }
      continue;
    }
    if (!headerName.startsWith(":") && !STRUCTURAL_HEADERS.has(lower)) {
      add("header-values", "Header values", "Headers", false, {
        name: headerName,
        value: headerVal,
        plainFrom: line.from + valStart,
        plainTo: line.to,
      });
    }
  }

  // 3. Body detection & parsing
  let bodyFormat = null;
  if (bodyStart >= 0 && bodyStart < plain.length) {
    const body = plain.slice(bodyStart);
    const mediaType = parseMediaType(contentType);

    if (isMessageFraming(framing)) {
      if (formatFromContentType(contentType) === "json") {
        bodyFormat = "json";
        detectFramedJsonBody(body, bodyStart, add, emptyAt);
      } else {
        bodyFormat = "protobuf";
        detectProtobufBody(body, bodyStart, add);
      }
    } else if (mediaType === "multipart/form-data") {
      bodyFormat = "multipart";
      detectMultipartBody(body, bodyStart, contentType, add);
    } else {
      bodyFormat = resolveBodyFormat({ contentType, bodyPreview: body.slice(0, 512) });
      if (bodyFormat === "form") {
        detectFormBody(body, bodyStart, add);
      } else if (bodyFormat === "json" || bodyFormat === "ndjson") {
        detectJsonBody(body, bodyStart, add, emptyAt);
      } else if (bodyFormat === "xml") {
        detectXmlBody(body, bodyStart, add);
      }
    }
  }

  const categories = CATEGORY_ORDER
    .map((id) => buckets.get(id))
    .filter((cat) => cat && cat.items.length > 0);
  const params = categories.flatMap((c) => c.items);

  const enrichedPositions = positions.map((pos) => {
    const matched =
      params.find((p) => p.marker && p.marker.from === pos.from && p.marker.to === pos.to) ??
      params.find((p) => p.marker && p.marker.index === pos.index);
    let location = "";
    if (matched) {
      const prefix = shortLocationPrefix(matched.category);
      location = prefix ? `${prefix}: ${matched.name}` : matched.name;
    } else {
      const lineNum = source.slice(0, pos.from).split("\n").length;
      location = `line ${lineNum}`;
    }
    return {
      ...pos,
      location,
      paramCategory: matched?.category ?? null,
    };
  });

  return { categories, params, positions: enrichedPositions, bodyFormat };
}

function detectFormBody(body, base, add) {
  let i = 0;
  while (i <= body.length) {
    const amp = body.indexOf("&", i);
    const end = amp >= 0 ? amp : body.length;
    if (end > i) {
      const seg = body.slice(i, end);
      const eq = seg.indexOf("=");
      if (eq >= 0) {
        const key = seg.slice(0, eq);
        const val = seg.slice(eq + 1);
        if (key.length > 0) {
          add("form-keys", "Form keys", "Body (Form)", false, {
            name: key,
            value: key,
            plainFrom: base + i,
            plainTo: base + i + eq,
          });
        }
        add("form-values", "Form values", "Body (Form)", true, {
          name: key || `(field ${i})`,
          value: val,
          plainFrom: base + i + eq + 1,
          plainTo: base + end,
        });
      } else {
        add("form-keys", "Form keys", "Body (Form)", false, {
          name: seg,
          value: seg,
          plainFrom: base + i,
          plainTo: base + end,
        });
      }
    }
    if (amp < 0) break;
    i = amp + 1;
  }
}

function detectJsonBody(body, base, add, emptyAt) {
  let i = 0;
  const len = body.length;
  const skipWs = () => {
    while (i < len && (body[i] === " " || body[i] === "\t" || body[i] === "\n" || body[i] === "\r")) i++;
  };
  const readString = () => {
    const open = i;
    i++;
    while (i < len) {
      if (body[i] === "\\") {
        i += 2;
        continue;
      }
      if (body[i] === '"') {
        const close = i;
        i++;
        return { innerFrom: open + 1, innerTo: close, raw: body.slice(open + 1, close) };
      }
      i++;
    }
    return null;
  };
  const findEmptyHit = (from, to) => {
    for (let p = from; p <= to; p++) {
      if (emptyAt.has(base + p)) return p;
    }
    return -1;
  };
  const readValue = (pathLabel) => {
    const wsStart = i;
    skipWs();
    if (i >= len) {
      const hit = findEmptyHit(wsStart, i);
      if (hit >= 0) {
        add("json-values", "JSON values", "Body (JSON)", true, {
          name: pathLabel || "value",
          value: "",
          plainFrom: base + hit,
          plainTo: base + hit,
        });
      }
      return;
    }
    const ch = body[i];
    if (ch === "{") {
      i++;
      skipWs();
      if (body[i] === "}") {
        i++;
        return;
      }
      while (i < len) {
        skipWs();
        if (body[i] !== '"') break;
        const key = readString();
        if (!key) break;
        const keyPath = pathLabel ? `${pathLabel}.${key.raw}` : key.raw;
        add("json-keys", "JSON keys", "Body (JSON)", false, {
          name: keyPath,
          value: key.raw,
          plainFrom: base + key.innerFrom,
          plainTo: base + key.innerTo,
        });
        skipWs();
        if (body[i] !== ":") break;
        i++;
        readValue(keyPath);
        skipWs();
        if (body[i] === ",") {
          i++;
          continue;
        }
        if (body[i] === "}") {
          i++;
          break;
        }
        break;
      }
    } else if (ch === "[") {
      i++;
      const arrWsStart = i;
      skipWs();
      if (body[i] === "]") {
        const hit = findEmptyHit(arrWsStart, i);
        if (hit >= 0) {
          add("json-values", "JSON values", "Body (JSON)", true, {
            name: `${pathLabel || ""}[0]`,
            value: "",
            plainFrom: base + hit,
            plainTo: base + hit,
          });
        }
        i++;
        return;
      }
      let idx = 0;
      while (i < len) {
        readValue(`${pathLabel || ""}[${idx}]`);
        idx++;
        skipWs();
        if (body[i] === ",") {
          i++;
          continue;
        }
        if (body[i] === "]") {
          i++;
          break;
        }
        break;
      }
    } else if (ch === '"') {
      const str = readString();
      if (!str) return;
      add("json-values", "JSON values", "Body (JSON)", true, {
        name: pathLabel || "value",
        value: str.raw,
        plainFrom: base + str.innerFrom,
        plainTo: base + str.innerTo,
      });
    } else if (ch === "," || ch === "}" || ch === "]") {
      // Bare empty marker (e.g. `"slot": @@@@` or `"slot": @@@@\n}`) stripped to zero width.
      const hit = findEmptyHit(wsStart, i);
      if (hit >= 0) {
        add("json-values", "JSON values", "Body (JSON)", true, {
          name: pathLabel || "value",
          value: "",
          plainFrom: base + hit,
          plainTo: base + hit,
        });
      }
    } else {
      const start = i;
      while (i < len && !/[\s,}\]]/.test(body[i])) i++;
      if (i > start) {
        const raw = body.slice(start, i);
        add("json-values", "JSON values", "Body (JSON)", true, {
          name: pathLabel || "value",
          value: raw,
          plainFrom: base + start,
          plainTo: base + i,
        });
      }
    }
  };

  while (i < len) {
    skipWs();
    if (i >= len) break;
    const before = i;
    readValue("");
    if (i === before) break;
  }
}

const MESSAGE_SEP = /^--- message(?: compressed)? ---$/;

function detectFramedJsonBody(body, base, add, emptyAt) {
  let pos = 0;
  let segStart = -1;
  const flush = (segEnd) => {
    if (segStart >= 0 && segEnd > segStart) {
      detectJsonBody(body.slice(segStart, segEnd), base + segStart, add, emptyAt);
    }
    segStart = -1;
  };
  while (pos < body.length) {
    const nl = body.indexOf("\n", pos);
    const lineEnd = nl >= 0 ? nl : body.length;
    const rawLine = body.slice(pos, lineEnd);
    const clean = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (MESSAGE_SEP.test(clean)) {
      flush(pos);
    } else if (segStart < 0) {
      segStart = pos;
    }
    if (nl < 0) break;
    pos = nl + 1;
  }
  flush(body.length);
}

function detectMultipartBody(body, base, contentType, add) {
  const bMatch = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(contentType);
  if (!bMatch) return;
  const boundary = "--" + (bMatch[1] || bMatch[2]);
  let pos = body.indexOf(boundary);
  while (pos >= 0) {
    const afterBoundary = pos + boundary.length;
    if (body.slice(afterBoundary, afterBoundary + 2) === "--") break;
    const nextBoundary = body.indexOf("\n" + boundary, afterBoundary);
    if (nextBoundary < 0) break;
    const partEnd = body[nextBoundary - 1] === "\r" ? nextBoundary - 1 : nextBoundary;
    const headerStart = body.indexOf("\n", afterBoundary);
    if (headerStart < 0 || headerStart >= partEnd) break;
    const sepCRLF = body.indexOf("\r\n\r\n", headerStart);
    const sepLF = body.indexOf("\n\n", headerStart);
    let partHeaderEnd = -1;
    let valStart = -1;
    if (sepCRLF >= 0 && sepCRLF < partEnd && (sepLF < 0 || sepCRLF < sepLF)) {
      partHeaderEnd = sepCRLF;
      valStart = sepCRLF + 4;
    } else if (sepLF >= 0 && sepLF < partEnd) {
      partHeaderEnd = sepLF;
      valStart = sepLF + 2;
    }
    if (valStart >= 0 && valStart <= partEnd) {
      const partHeaders = body.slice(headerStart, partHeaderEnd);
      const nameMatch = /;\s*name=(?:"([^"]+)"|([^\s;]+))/i.exec(partHeaders);
      const hasFilename = /;\s*filename\*?\s*=/i.test(partHeaders);
      const fieldName = nameMatch?.[1] || nameMatch?.[2];
      if (fieldName && !hasFilename) {
        add("multipart-values", "Multipart values", "Body (Multipart)", true, {
          name: fieldName,
          value: body.slice(valStart, partEnd),
          plainFrom: base + valStart,
          plainTo: base + partEnd,
        });
      }
    }
    pos = nextBoundary + 1;
  }
}

function detectXmlBody(body, base, add) {
  const tagRe = /<([A-Za-z_][\w:.-]*)([^<>]*?)(\/?)>/g;
  let m;
  while ((m = tagRe.exec(body))) {
    const tagName = m[1];
    const attrs = m[2];
    const attrsBase = m.index + 1 + tagName.length;
    const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(["'])([^"']*)\2/g;
    let a;
    while ((a = attrRe.exec(attrs))) {
      const attrName = a[1];
      if (attrName === "xmlns" || attrName.startsWith("xmlns:")) continue;
      const valRelStart = a.index + a[0].indexOf(a[2]) + 1;
      const valRelEnd = valRelStart + a[3].length;
      add("xml-attrs", "XML attributes", "Body (XML)", true, {
        name: `${tagName}@${attrName}`,
        value: a[3],
        plainFrom: base + attrsBase + valRelStart,
        plainTo: base + attrsBase + valRelEnd,
      });
    }
  }
  const leafRe = /<([A-Za-z_][\w:.-]*)(?:\s[^<>]*)?>([^<>]*)<\/\1>/g;
  while ((m = leafRe.exec(body))) {
    const inner = m[2];
    const openEnd = m.index + m[0].indexOf(">") + 1;
    if (inner === "") {
      add("xml-values", "XML values", "Body (XML)", true, {
        name: m[1],
        value: "",
        plainFrom: base + openEnd,
        plainTo: base + openEnd,
      });
      continue;
    }
    const trimmed = inner.trim();
    if (!trimmed) continue;
    const lead = inner.indexOf(trimmed);
    const valStart = openEnd + lead;
    add("xml-values", "XML values", "Body (XML)", true, {
      name: m[1],
      value: trimmed,
      plainFrom: base + valStart,
      plainTo: base + valStart + trimmed.length,
    });
  }
}

const PROTO_WIRE = "(?:(?:VARINT|I64|LEN|SGROUP|EGROUP|I32)\\s+)?";
const PROTO_STR_LINE = new RegExp(`^(\\s*([A-Za-z0-9_]+)\\s*:\\s*${PROTO_WIRE}\\{?\\s*")((?:\\\\.|[^"\\\\])*)(")`);
const PROTO_SCALAR_LINE = new RegExp(
  `^(\\s*([A-Za-z0-9_]+)\\s*:\\s*${PROTO_WIRE})(-?(?:0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)(?:i32|i64|z)?|true|false|[A-Z][A-Z0-9_]+)\\s*(?:#.*)?$`,
);
const PROTO_INLINE_MSG = new RegExp(`^(\\s*([A-Za-z0-9_]+)\\s*:\\s*${PROTO_WIRE}\\{)(.+)\\}\\s*(?:#.*)?$`);

function scanProtoLine(line, lineOffset, base, prefix, add) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("---") || trimmed.startsWith("#")) return;
  const strMatch = PROTO_STR_LINE.exec(line);
  if (strMatch) {
    const valFrom = lineOffset + strMatch[1].length;
    const valTo = valFrom + strMatch[3].length;
    add("proto-values", "Protobuf values", "Body (Protobuf)", true, {
      name: prefix ? `${prefix}.${strMatch[2]}` : strMatch[2],
      value: strMatch[3],
      plainFrom: base + valFrom,
      plainTo: base + valTo,
    });
    return;
  }
  const scalarMatch = PROTO_SCALAR_LINE.exec(line);
  if (scalarMatch) {
    const valFrom = lineOffset + scalarMatch[1].length;
    const valTo = valFrom + scalarMatch[3].length;
    add("proto-values", "Protobuf values", "Body (Protobuf)", true, {
      name: prefix ? `${prefix}.${scalarMatch[2]}` : scalarMatch[2],
      value: scalarMatch[3],
      plainFrom: base + valFrom,
      plainTo: base + valTo,
    });
    return;
  }
  const inlineMsg = PROTO_INLINE_MSG.exec(line);
  if (inlineMsg) {
    const nextPrefix = prefix ? `${prefix}.${inlineMsg[2]}` : inlineMsg[2];
    scanProtoLine(inlineMsg[3], lineOffset + inlineMsg[1].length, base, nextPrefix, add);
  }
}

function detectProtobufBody(body, base, add) {
  const lines = body.split("\n");
  let offset = 0;
  for (const rawLine of lines) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    scanProtoLine(line, offset, base, "", add);
    offset += rawLine.length + 1;
  }
}

const SPLIT_GROUP_DEFS = [
  ["query", "Query", "query-values", "query-keys", "Keys"],
  ["cookies", "Cookies", "cookie-values", null, "Keys"],
  ["form", "Form", "form-values", "form-keys", "Keys"],
  ["json", "JSON", "json-values", "json-keys", "Keys"],
  ["multipart", "Multipart", "multipart-values", null, "Keys"],
  ["xml", "XML", "xml-values", "xml-attrs", "Attrs"],
  ["proto", "Protobuf", "proto-values", null, "Keys"],
  ["headers", "Headers", "header-values", null, "Keys"],
  ["path", "Path", "path", null, "Keys"],
];

/**
 * Groups detected categories into the ordered Mark split-button groups,
 * omitting any category not present in the current template.
 */
export function buildSplitGroups(categories) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const groups = [];
  for (const [id, label, primaryId, secondaryId, secondaryTab] of SPLIT_GROUP_DEFS) {
    const primary = byId.get(primaryId);
    const secondary = secondaryId ? byId.get(secondaryId) : null;
    if (!primary && !secondary) continue;
    groups.push({
      id,
      label,
      primary: primary || secondary,
      secondary: primary && secondary ? secondary : null,
      primaryTab: primary ? "Values" : secondaryTab,
      secondaryTab,
    });
  }
  return groups;
}

/** Truncates a parameter or fallback value for compact display, labelling empty strings as `(empty)`. */
export function shortValue(v, max = 24) {
  if (v === "") return "(empty)";
  const str = String(v ?? "");
  return str.length > max ? `${str.slice(0, max)}…` : str;
}

/** Returns the raw-offset highlight span for hovering or focusing a detected parameter. */
export function hoverRangeFor(param) {
  return {
    from: param.marked ? param.from : param.rawFrom,
    to: param.marked ? param.to : param.rawTo,
    kind: param.marked ? "focus" : "add",
  };
}

/**
 * Escapes raw fallback text only where needed so wrapping it in `@@...@@`
 * produces a valid, self-closing marker:
 * - preserves existing `\\` and `\@` escapes without double-escaping;
 * - escapes a lone trailing `\` as `\\` so it does not escape the closing `@@`;
 * - escapes any unescaped `@@` run or trailing `@` as `\@` so it does not close early.
 */
function escapeForMarker(raw) {
  if (!raw) return raw;
  let out = "";
  let changed = false;
  let i = 0;
  while (i < raw.length) {
    if (isEscape(raw, i)) {
      out += raw[i] + raw[i + 1];
      i += 2;
      continue;
    }
    const ch = raw[i];
    if (ch === "\\" && i === raw.length - 1) {
      out += "\\\\";
      changed = true;
      i++;
      continue;
    }
    if (ch === "@") {
      let end = i + 1;
      while (end < raw.length && raw[end] === "@") end++;
      const runLen = end - i;
      if (runLen >= 2 || end === raw.length) {
        out += "\\@".repeat(runLen);
        changed = true;
      } else {
        out += "@";
      }
      i = end;
      continue;
    }
    out += ch;
    i++;
  }
  return changed ? out : raw;
}

function wrapChangesFor(text, from, to) {
  if (from === to) return [{ from, to, insert: "@@@@" }];
  if (typeof text === "string") {
    const raw = text.slice(from, to);
    const escaped = escapeForMarker(raw);
    if (escaped !== raw) {
      return [{ from, to, insert: `@@${escaped}@@` }];
    }
  }
  return [
    { from, to: from, insert: "@@" },
    { from: to, to, insert: "@@" },
  ];
}

function unwrapChangesFor(marker) {
  if (marker.innerFrom === marker.innerTo) {
    return [{ from: marker.from, to: marker.to, insert: "" }];
  }
  return [
    { from: marker.from, to: marker.innerFrom, insert: "" },
    { from: marker.innerTo, to: marker.to, insert: "" },
  ];
}

/**
 * Computes CodeMirror change specs (in raw template offsets) to additively
 * wrap all unmarked `params` in plain `@@...@@`, skipping overlapping spans.
 */
export function buildAddChanges(text, params) {
  const unmarked = (params || [])
    .filter((p) => !p.marked)
    .sort((a, b) => a.rawFrom - b.rawFrom || a.rawTo - b.rawTo);
  const changes = [];
  let lastEnd = -1;
  for (const p of unmarked) {
    if (p.rawFrom < lastEnd) continue;
    if (p.rawFrom === lastEnd && p.rawFrom === p.rawTo) continue;
    changes.push(...wrapChangesFor(text, p.rawFrom, p.rawTo));
    lastEnd = p.rawTo;
  }
  return changes;
}

/**
 * Computes CodeMirror change specs (in raw template offsets) to toggle a
 * single parameter on or off. Explicit `{{.Payload ...}}` actions are left intact.
 */
export function buildToggleChanges(text, param) {
  if (!param) return [];
  if (param.marked) {
    if (param.marker?.kind === "marker") return unwrapChangesFor(param.marker);
    return [];
  }
  return wrapChangesFor(text, param.rawFrom, param.rawTo);
}

/**
 * Computes CodeMirror change specs (in raw template offsets) to strip all
 * `@@...@@` markers (and their `.fn()` chains) back to their fallback values.
 */
export function buildClearChanges(text) {
  const markers = parsePositions(text).filter((p) => p.kind === "marker");
  return markers.flatMap(unwrapChangesFor);
}

/**
 * Filters detected parameter categories by a case-insensitive query matching
 * category label, parameter name, or parameter value.
 */
export function filterParameterCategories(categories, query) {
  const list = categories || [];
  const q = (query || "").trim().toLowerCase();
  if (!q) return list;
  const out = [];
  for (const cat of list) {
    const labelMatches = cat.label.toLowerCase().includes(q);
    const items = labelMatches
      ? cat.items
      : cat.items.filter(
          (item) =>
            item.name.toLowerCase().includes(q) ||
            item.value.toLowerCase().includes(q),
        );
    if (items.length > 0) out.push({ ...cat, items });
  }
  return out;
}
