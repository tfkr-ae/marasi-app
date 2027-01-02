// Lays out XML by its tags, comments and instructions. Whitespace is text to
// XML, so it changes only in an element that holds other elements and no
// text of its own. Any other element, and one with xml:space="preserve",
// stays as it is with all that is in it.
import { decodeBytes, encodeSafe, growBuffer, MAX_INDENT_BYTES } from "./bytes.js";
import { countBreaksIn, lineBreak, past } from "./lines.js";

const isSpace = (c) => c === 32 || c === 10 || c === 9 || c === 13;

const OPEN = 0; // a start tag
const CLOSE = 1; // an end tag
const EMPTY = 2; // an empty element's tag
const TEXT = 3; // text, or a CDATA section
const COMMENT = 4;
const OTHER = 5; // an instruction, the XML declaration or the document type

const NAME = /[^\s/>]+/y;
const NAME_START = /[^\s!-9;-@[-^`{-\x7f]/;
const KEEPS_SPACE = /\sxml:space\s*=\s*["']preserve["']/;

// Lookup tables for the UTF-8 byte scanner.
// NAME_START_BYTE[b]: 1 = valid ASCII name start, 2 = non-ASCII UTF-8 byte (>= 0x80), 0 = not name start.
const NAME_START_BYTE = new Uint8Array(256);
for (let c = 0; c < 128; c++) {
  if (NAME_START.test(String.fromCharCode(c))) NAME_START_BYTE[c] = 1;
}
NAME_START_BYTE.fill(2, 128, 256);

// NAME_STOP_BYTE[b]: 1 if ASCII whitespace (9..13, 32), '/' (47), or '>' (62).
const NAME_STOP_BYTE = new Uint8Array(256);
NAME_STOP_BYTE[9] = NAME_STOP_BYTE[10] = NAME_STOP_BYTE[11] = NAME_STOP_BYTE[12] = NAME_STOP_BYTE[13] = NAME_STOP_BYTE[32] = 1;
NAME_STOP_BYTE[47] = NAME_STOP_BYTE[62] = 1;

function isUtf8NonAsciiSpace(src, i, n) {
  const b0 = src[i];
  if (b0 === 0xc2) return i + 1 < n && src[i + 1] === 0xa0; // U+00A0
  if (b0 === 0xe1) return i + 2 < n && src[i + 1] === 0x9a && src[i + 2] === 0x80; // U+1680
  if (b0 === 0xe2) {
    if (i + 2 >= n) return false;
    const b1 = src[i + 1];
    const b2 = src[i + 2];
    if (b1 === 0x80) return (b2 >= 0x80 && b2 <= 0x8a) || b2 === 0xa8 || b2 === 0xa9 || b2 === 0xaf; // U+2000..200A, 2028, 2029, 202F
    if (b1 === 0x81) return b2 === 0x9f; // U+205F
    return false;
  }
  if (b0 === 0xe3) return i + 2 < n && src[i + 1] === 0x80 && src[i + 2] === 0x80; // U+3000
  if (b0 === 0xef) return i + 2 < n && src[i + 1] === 0xbb && src[i + 2] === 0xbf; // U+FEFF
  return false;
}

function isNameStartByte(src, i, n) {
  if (i >= n) return false;
  const k = NAME_START_BYTE[src[i]];
  if (k !== 2) return k === 1;
  return !isUtf8NonAsciiSpace(src, i, n);
}

function scanNameEndBytes(src, i, n) {
  while (i < n) {
    const b = src[i];
    if (b < 128) {
      if (NAME_STOP_BYTE[b]) break;
      i++;
    } else {
      if (isUtf8NonAsciiSpace(src, i, n)) break;
      i++;
    }
  }
  return i;
}

function hashBytes(src, from, to) {
  let h = 2166136261;
  for (let i = from; i < to; i++) h = Math.imul(h ^ src[i], 16777619);
  return h >>> 0;
}

function equalBytes(src, a, b, len) {
  for (let k = 0; k < len; k++) if (src[a + k] !== src[b + k]) return false;
  return true;
}

function pastSeq2(src, b0, b1, i, n) {
  while (i + 1 < n) {
    const p = src.indexOf(b0, i);
    if (p < 0 || p + 1 >= n) return n;
    if (src[p + 1] === b1) return p + 2;
    i = p + 1;
  }
  return n;
}

function pastSeq3(src, b0, b1, b2, i, n) {
  while (i + 2 < n) {
    const p = src.indexOf(b0, i);
    if (p < 0 || p + 2 >= n) return n;
    if (src[p + 1] === b1 && src[p + 2] === b2) return p + 3;
    i = p + 1;
  }
  return n;
}

function doctypeEndBytes(src, i, n) {
  let inside = false;
  while (i < n) {
    const c = src[i];
    if (c === 91) { // [
      inside = true;
      i++;
    } else if (c === 93) { // ]
      inside = false;
      i++;
    } else if (c === 62) { // >
      i++;
      if (!inside) return i;
    } else if (c === 34 || c === 39) { // " or '
      const p = src.indexOf(c, i + 1);
      i = p < 0 ? n : p + 1;
    } else if (c === 60 && i + 1 < n) {
      const next = src[i + 1];
      if (next === 63) { // <?
        i = pastSeq2(src, 63, 62, i + 2, n);
      } else if (next === 33 && i + 3 < n && src[i + 2] === 45 && src[i + 3] === 45) { // <!--
        i = pastSeq3(src, 45, 45, 62, i + 4, n);
      } else {
        i++;
      }
    } else {
      i++;
    }
  }
  return n;
}

function containsXmlSpaceBytes(src, from, to) {
  // Search for "xml:space" (9 bytes: 120,109,108,58,115,112,97,99,101)
  let p = from;
  while (p + 9 <= to) {
    p = src.indexOf(58, p + 3); // ':'
    if (p < 0 || p + 6 > to) return false;
    if (
      src[p - 3] === 120 && src[p - 2] === 109 && src[p - 1] === 108 &&
      src[p + 1] === 115 && src[p + 2] === 112 && src[p + 3] === 97 && src[p + 4] === 99 && src[p + 5] === 101
    ) {
      return true;
    }
    p++;
  }
  return false;
}

function keepsSpaceInTagBytes(src, from, to) {
  // Matches /\sxml:space\s*=\s*["']preserve["']/
  let p = from;
  while (p + 19 <= to) {
    p = src.indexOf(58, p + 4); // ':'
    if (p < 0 || p + 15 > to) return false;
    if (
      src[p - 3] === 120 && src[p - 2] === 109 && src[p - 1] === 108 &&
      src[p + 1] === 115 && src[p + 2] === 112 && src[p + 3] === 97 && src[p + 4] === 99 && src[p + 5] === 101
    ) {
      const before = src[p - 4];
      if (before === 32 || (before >= 9 && before <= 13)) {
        let q = p + 6;
        while (q < to && (src[q] === 32 || (src[q] >= 9 && src[q] <= 13))) q++;
        if (q < to && src[q] === 61) { // '='
          q++;
          while (q < to && (src[q] === 32 || (src[q] >= 9 && src[q] <= 13))) q++;
          if (q + 10 <= to) {
            const qt = src[q];
            if (
              (qt === 34 || qt === 39) &&
              src[q + 1] === 112 && src[q + 2] === 114 && src[q + 3] === 101 && src[q + 4] === 115 &&
              src[q + 5] === 101 && src[q + 6] === 114 && src[q + 7] === 118 && src[q + 8] === 101 &&
              (src[q + 9] === 34 || src[q + 9] === 39)
            ) {
              return true;
            }
          }
        }
      }
    }
    p++;
  }
  return false;
}

function growI32(arr, cap) {
  const next = new Int32Array(cap);
  next.set(arr);
  return next;
}

function growU8(arr, cap) {
  const next = new Uint8Array(cap);
  next.set(arr);
  return next;
}

function growU32(arr, cap) {
  const next = new Uint32Array(cap);
  next.set(arr);
  return next;
}

function countBreaksBytes(src, from, to) {
  let count = 0;
  for (let i = from; i < to; i++) {
    const c = src[i];
    if (c === 10) count++;
    else if (c === 13) {
      count++;
      if (i + 1 < to && src[i + 1] === 10) i++;
    }
  }
  return count;
}

function writeIndent(out, w, d, extraBlank) {
  if (extraBlank) out[w++] = 10;
  const n = (d < MAX_INDENT_BYTES ? d : MAX_INDENT_BYTES) << 1;
  out[w++] = 10;
  const end = w + n;
  while (w < end) {
    out[w] = 32;
    out[w + 1] = 32;
    w += 2;
  }
  return w;
}

function xmlBytes(src) {
  const n = src.length;
  let cap = Math.max(64, n >> 3);
  let kinds = new Uint8Array(cap);
  let from = new Int32Array(cap);
  let to = new Int32Array(cap);
  // `link[t]`: for OPEN, skipTo token index (0 = lay out); for CLOSE, startOf token index.
  let link = new Int32Array(cap);
  let count = 0;

  // Open element stack stored in flat typed arrays (zero object/string allocation per tag).
  let sCap = 64;
  let sStartTok = new Int32Array(sCap);
  let sNameFrom = new Int32Array(sCap);
  let sNameLen = new Int32Array(sCap);
  let sNameHash = new Uint32Array(sCap);
  let sHoldsEl = new Uint8Array(sCap);
  let sKeeps = new Uint8Array(sCap);
  let sp = 0;

  // Hash-bucket counts for O(1) rejection of stray end tags.
  const hashCounts = new Uint32Array(4096);
  let openMap = null;
  const decodeName = (nf, nl) => decodeBytes(src.subarray(nf, nf + nl), nl);

  const closeTop = (nextIdx) => {
    sp--;
    hashCounts[sNameHash[sp] & 4095]--;
    if (openMap) {
      const key = decodeName(sNameFrom[sp], sNameLen[sp]);
      const c = openMap.get(key) - 1;
      if (c > 0) openMap.set(key, c);
      else openMap.delete(key);
    }
    link[sStartTok[sp]] = sHoldsEl[sp] && !sKeeps[sp] ? 0 : nextIdx;
  };

  let i = 0;
  for (;;) {
    if (i < n && src[i] <= 32) {
      while (i < n && (src[i] === 32 || src[i] === 10 || src[i] === 9 || src[i] === 13)) i++;
    }
    if (i >= n) break;
    const start = i;
    const index = count;
    let kind = OTHER;

    if (src[i] !== 60) { // not '<'
      kind = TEXT;
      let p = i + 1;
      const fastEnd = p + 64 < n ? p + 64 : n;
      while (p < fastEnd && src[p] !== 60) p++;
      if (p === fastEnd && p < n) {
        const nextLt = src.indexOf(60, p);
        p = nextLt < 0 ? n : nextLt;
      }
      i = p;
    } else {
      const b1 = i + 1 < n ? src[i + 1] : 0;
      if (b1 === 47) { // </
        kind = CLOSE;
        const nf = i + 2;
        let ne = nf;
        let h = 2166136261;
        while (ne < n) {
          const b = src[ne];
          if (b < 128) {
            if (NAME_STOP_BYTE[b]) break;
          } else if (isUtf8NonAsciiSpace(src, ne, n)) break;
          h = Math.imul(h ^ b, 16777619);
          ne++;
        }
        h = h >>> 0;
        const nl = ne - nf;
        if (ne < n && src[ne] === 62) {
          i = ne + 1;
        } else {
          const gt = src.indexOf(62, ne);
          i = gt < 0 ? n : gt + 1;
        }
        if (nl > 0 && sp > 0) {
          const top = sp - 1;
          if (sNameHash[top] === h && sNameLen[top] === nl && equalBytes(src, sNameFrom[top], nf, nl)) {
            link[index] = sStartTok[top];
            closeTop(index + 1);
          } else if (hashCounts[h & 4095] > 0) {
            let found = false;
            if (sp <= 32) {
              for (let k = top - 1; k >= 0; k--) {
                if (sNameHash[k] === h && sNameLen[k] === nl && equalBytes(src, sNameFrom[k], nf, nl)) {
                  found = true;
                  break;
                }
              }
            } else {
              if (!openMap) {
                openMap = new Map();
                for (let k = 0; k < sp; k++) {
                  const key = decodeName(sNameFrom[k], sNameLen[k]);
                  openMap.set(key, (openMap.get(key) ?? 0) + 1);
                }
              }
              found = (openMap.get(decodeName(nf, nl)) ?? 0) > 0;
            }
            if (found) {
              while (
                sNameHash[sp - 1] !== h ||
                sNameLen[sp - 1] !== nl ||
                !equalBytes(src, sNameFrom[sp - 1], nf, nl)
              ) {
                closeTop(index);
              }
              link[index] = sStartTok[sp - 1];
              closeTop(index + 1);
            } else {
              kind = OTHER;
            }
          } else {
            kind = OTHER;
          }
        } else {
          kind = OTHER;
        }
      } else if (b1 === 33) { // <!
        if (i + 3 < n && src[i + 2] === 45 && src[i + 3] === 45) { // <!--
          kind = COMMENT;
          i = pastSeq3(src, 45, 45, 62, i + 4, n);
        } else if (
          i + 8 < n &&
          src[i + 2] === 91 && src[i + 3] === 67 && src[i + 4] === 68 &&
          src[i + 5] === 65 && src[i + 6] === 84 && src[i + 7] === 65 && src[i + 8] === 91
        ) { // <![CDATA[
          kind = TEXT;
          let p = i + 9;
          const fastEnd = p + 64 < n ? p + 64 : n;
          while (p + 2 < fastEnd) {
            if (src[p] === 93 && src[p + 1] === 93 && src[p + 2] === 62) {
              p += 3;
              break;
            }
            p++;
          }
          if (p + 2 >= fastEnd && (p < 3 || src[p - 3] !== 93 || src[p - 2] !== 93 || src[p - 1] !== 62)) {
            p = pastSeq3(src, 93, 93, 62, p, n);
          }
          i = p;
        } else if (
          i + 8 < n &&
          src[i + 2] === 68 && src[i + 3] === 79 && src[i + 4] === 67 &&
          src[i + 5] === 84 && src[i + 6] === 89 && src[i + 7] === 80 && src[i + 8] === 69
        ) { // <!DOCTYPE
          i = doctypeEndBytes(src, i + 9, n);
          if (containsXmlSpaceBytes(src, start, i)) return null;
        } else {
          kind = TEXT;
          const nextLt = src.indexOf(60, i + 1);
          i = nextLt < 0 ? n : nextLt;
        }
      } else if (b1 === 63) { // <?
        i = pastSeq2(src, 63, 62, i + 2, n);
      } else if (isNameStartByte(src, i + 1, n)) {
        const nf = i + 1;
        let ne = nf;
        let h = 2166136261;
        while (ne < n) {
          const b = src[ne];
          if (b < 128) {
            if (NAME_STOP_BYTE[b]) break;
          } else if (isUtf8NonAsciiSpace(src, ne, n)) break;
          h = Math.imul(h ^ b, 16777619);
          ne++;
        }
        h = h >>> 0;
        let p = ne;
        let hasColon = false;
        if (p < n && src[p] === 62) {
          p++;
        } else {
          while (p < n) {
            const c = src[p];
            if (c === 62) { // >
              p++;
              break;
            }
            if (c === 34 || c === 39) {
              p++;
              const qEnd = p + 64 < n ? p + 64 : n;
              while (p < qEnd && src[p] !== c) p++;
              if (p === qEnd && p < n) {
                const q = src.indexOf(c, p);
                if (q < 0) {
                  p = n;
                  break;
                }
                p = q;
              }
              if (p >= n) break;
              p++;
              continue;
            }
            if (c === 58) hasColon = true;
            p++;
          }
        }
        i = p;
        if (sp > 0) sHoldsEl[sp - 1] = 1;
        if (i >= 2 && src[i - 2] !== 47) {
          kind = OPEN;
          if (sp >= sCap) {
            sCap *= 2;
            sStartTok = growI32(sStartTok, sCap);
            sNameFrom = growI32(sNameFrom, sCap);
            sNameLen = growI32(sNameLen, sCap);
            sNameHash = growU32(sNameHash, sCap);
            sHoldsEl = growU8(sHoldsEl, sCap);
            sKeeps = growU8(sKeeps, sCap);
          }
          const nl = ne - nf;
          sStartTok[sp] = index;
          sNameFrom[sp] = nf;
          sNameLen[sp] = nl;
          sNameHash[sp] = h;
          sHoldsEl[sp] = 0;
          sKeeps[sp] = hasColon && keepsSpaceInTagBytes(src, ne, i) ? 1 : 0;
          sp++;
          hashCounts[h & 4095]++;
          if (openMap) {
            const key = decodeName(nf, nl);
            openMap.set(key, (openMap.get(key) ?? 0) + 1);
          }
        }
      } else {
        kind = TEXT;
        const nextLt = src.indexOf(60, i + 1);
        i = nextLt < 0 ? n : nextLt;
      }
    }

    if (kind === TEXT && sp > 0) sKeeps[sp - 1] = 1;
    if (count >= cap) {
      cap *= 2;
      kinds = growU8(kinds, cap);
      from = growI32(from, cap);
      to = growI32(to, cap);
      link = growI32(link, cap);
    }
    kinds[count] = kind;
    from[count] = start;
    to[count] = i;
    count++;
  }
  while (sp > 0) closeTop(count);

  // Pass 2: write formatted output directly into a flat Uint8Array.
  let out = new Uint8Array(Math.max(256, n + (n >> 1)));
  let outCap = out.length;
  let w = 0;
  let copied = 0;
  let depth = 0;
  // Open laid-out element token stack (replaces O(count) depths array with O(depth) stack).
  let dCap = 64;
  let openTok = new Int32Array(dCap);
  let dp = 0;
  let gap = 0;
  let before = OTHER;

  for (let t = 0; t < count; ) {
    const kind = kinds[t];
    if (kind === CLOSE) {
      const target = link[t];
      while (dp > 0 && openTok[dp - 1] !== target) dp--;
      if (dp > 0) dp--;
      depth = dp;
    }
    const start = from[t];
    let action = 0; // 0 = keep `src[gap..start)`, 1 = empty "", 2 = indent(depth), 3 = "\n" + indent(depth)
    if (t === 0 && kind !== TEXT) {
      const isXmlDecl =
        start + 5 <= n &&
        src[start] === 60 && src[start + 1] === 63 && src[start + 2] === 120 && src[start + 3] === 109 && src[start + 4] === 108;
      if (!isXmlDecl && gap !== start) action = 1;
    } else if (kind !== TEXT && before !== TEXT) {
      const gapLen = start - gap;
      const breaks = gapLen === 0 ? 0 : countBreaksBytes(src, gap, start);
      if (kind !== COMMENT || breaks > 0 || gapLen === 0) {
        action = breaks > 1 && kind !== CLOSE ? 3 : 2;
      }
    }

    if (action !== 0) {
      const copyLen = gap - copied;
      const need = copyLen + 256;
      if (w + need > outCap) {
        out = growBuffer(out, w, w + need);
        outCap = out.length;
      }
      if (copyLen > 0) {
        if (copyLen <= 128) {
          for (let p = copied; p < gap; p++) out[w++] = src[p];
        } else {
          out.set(src.subarray(copied, gap), w);
          w += copyLen;
        }
      }
      if (action >= 2) w = writeIndent(out, w, depth, action === 3);
      copied = start;
    }

    if (kind === OPEN && link[t] === 0) {
      if (dp >= dCap) {
        dCap *= 2;
        openTok = growI32(openTok, dCap);
      }
      openTok[dp++] = t;
      depth = dp;
      gap = to[t];
      t++;
    } else {
      const token = t;
      t = kind === OPEN ? link[t] : t + 1;
      const unended = kind === OPEN && t === count && (kinds[t - 1] !== CLOSE || link[t - 1] !== token);
      gap = unended ? n : to[t - 1];
    }
    before = kind;
  }

  const tailLen = gap - copied;
  if (tailLen > 0) {
    if (w + tailLen > outCap) {
      out = growBuffer(out, w, w + tailLen);
    }
    out.set(src.subarray(copied, gap), w);
    w += tailLen;
  }
  return { out, length: w };
}

/** Byte-buffer XML layout: formats UTF-8 `src` into `{ out, length }`, or null when XML must stay verbatim. */
export const xmlToBytes = xmlBytes;

/** Where the text at `i`, which can start with a `<`, ends. */
function textEnd(text, i) {
  const next = text.indexOf("<", i + 1);
  return next < 0 ? text.length : next;
}

/** Where the tag at `i` ends. A `>` in quotes doesn't end it. */
function tagEnd(text, i) {
  for (; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 62) return i + 1;
    if (c === 34 || c === 39) {
      i = text.indexOf(text[i], i + 1);
      if (i < 0) break;
    }
  }
  return text.length;
}

/** Where the document type at `i` ends, past the declarations in its brackets. */
function doctypeEnd(text, i) {
  const mark = /["'[\]>]|<!--|<\?/g;
  mark.lastIndex = i;
  let inside = false;
  for (let match; (match = mark.exec(text)); ) {
    const [found] = match;
    if (found === "[") inside = true;
    else if (found === "]") inside = false;
    else if (found === ">") {
      if (!inside) return mark.lastIndex;
    } else mark.lastIndex = past(text, found === "<!--" ? "-->" : found === "<?" ? "?>" : found, mark.lastIndex);
  }
  return text.length;
}

/**
 * The tokens of `text`, without the whitespace between them: their kinds,
 * where they start and end, and, for a start tag whose element stays as it
 * is, the index of the token after that element, or 0 for one to lay out;
 * for an end tag, the index of its start tag.
 * Null when all of the text must stay as it is. (UTF-16 fallback for unpaired surrogates.)
 */
function read(text) {
  const kinds = [];
  const from = [];
  const to = [];
  const skipTo = [];
  const startOf = [];
  const starts = [];
  const names = [];
  const holdsElement = [];
  const keeps = [];
  const counts = new Map();
  let i = 0;

  const nameAt = (at) => {
    NAME.lastIndex = at;
    return NAME.exec(text)?.[0];
  };
  const close = (next) => {
    const name = names.pop();
    counts.set(name, counts.get(name) - 1);
    const staysAsIs = keeps.pop();
    skipTo[starts.pop()] = holdsElement.pop() && !staysAsIs ? 0 : next;
  };

  for (;;) {
    while (isSpace(text.charCodeAt(i))) i++;
    if (i >= text.length) break;
    const start = i;
    const index = kinds.length;
    let kind = OTHER;
    if (text.charCodeAt(i) !== 60) {
      kind = TEXT;
      i = textEnd(text, i);
    } else if (text.startsWith("<!--", i)) {
      kind = COMMENT;
      i = past(text, "-->", i + 4);
    } else if (text.startsWith("<![CDATA[", i)) {
      kind = TEXT;
      i = past(text, "]]>", i + 9);
    } else if (text.startsWith("<?", i)) i = past(text, "?>", i + 2);
    else if (text.startsWith("<!DOCTYPE", i)) {
      i = doctypeEnd(text, i);
      if (text.slice(start, i).includes("xml:space")) return null;
    } else if (text.startsWith("</", i)) {
      kind = CLOSE;
      const name = nameAt(i + 2);
      i = past(text, ">", i);
      if (counts.get(name)) {
        while (names.at(-1) !== name) close(index);
        startOf[index] = starts.at(-1);
        close(index + 1);
      } else kind = OTHER;
    } else if (NAME_START.test(text[i + 1] ?? "")) {
      i = tagEnd(text, i);
      if (starts.length) holdsElement[holdsElement.length - 1] = true;
      if (text.charCodeAt(i - 2) !== 47) {
        kind = OPEN;
        const name = nameAt(start + 1);
        counts.set(name, (counts.get(name) ?? 0) + 1);
        names.push(name);
        starts.push(index);
        holdsElement.push(false);
        keeps.push(KEEPS_SPACE.test(text.slice(start, i)));
      }
    } else {
      kind = TEXT;
      i = textEnd(text, i);
    }
    if (kind === TEXT && starts.length) keeps[keeps.length - 1] = true;
    kinds.push(kind);
    from.push(start);
    to.push(i);
  }
  while (starts.length) close(kinds.length);
  return { kinds, from, to, skipTo, startOf };
}

export function xml(text) {
  if (!text) return "";
  if (text.length >= 512) {
    const src = encodeSafe(text);
    if (src) {
      const formatted = xmlBytes(src);
      return formatted === null ? text : decodeBytes(formatted.out, formatted.length);
    }
  }
  const tokens = read(text);
  if (!tokens) return text;
  const { kinds, from, to, skipTo, startOf } = tokens;
  const out = [];
  let copied = 0;
  let depth = 0;
  const depths = [];
  let gap = 0;
  let before = OTHER;

  for (let t = 0; t < kinds.length; ) {
    const kind = kinds[t];
    if (kind === CLOSE) depth = depths[startOf[t]];
    const start = from[t];
    const was = text.slice(gap, start);
    let space = was;
    if (t === 0 && kind !== TEXT) {
      if (!text.startsWith("<?xml", start)) space = "";
    } else if (kind !== TEXT && before !== TEXT) {
      const breaks = countBreaksIn(text, gap, start);
      if (kind !== COMMENT || breaks || !was) space = breaks > 1 && kind !== CLOSE ? `\n${lineBreak(depth)}` : lineBreak(depth);
    }
    if (space !== was) {
      out.push(text.slice(copied, gap), space);
      copied = start;
    }
    if (kind === OPEN && !skipTo[t]) {
      depths[t] = depth++;
      t++;
      gap = to[t - 1];
    } else {
      const token = t;
      t = kind === OPEN ? skipTo[t] : t + 1;
      const unended = kind === OPEN && t === kinds.length && startOf[t - 1] !== token;
      gap = unended ? text.length : to[t - 1];
    }
    before = kind;
  }
  out.push(text.slice(copied, gap));
  return out.join("");
}
