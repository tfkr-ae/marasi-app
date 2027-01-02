// Reads HTML into tokens, with as much of the standard's tree building as it
// takes to know which element each is in and where whitespace would change
// the tree. Where that is too much to follow, the whitespace is fixed.
import { past } from "./lines.js";

export const TEXT = 0;
export const COMMENT = 1; // or a doctype or an instruction
export const OPEN = 2; // a start tag
export const CLOSE = 3; // an end tag that ends an element
export const EMPTY = 4; // a start tag with no content or end tag, a whole element that stays as it is, or a tag cut short
export const RAW = 5; // a whole `<script>` or `<style>`
export const IGNORED = 6; // a tag that does nothing
export const END = 7; // `</body>` or `</html>`, which what follows can undo

export const BLOCK = 1; // starts and ends a line, as browsers show it
export const HIDDEN = 2; // shows nothing
export const ATOM = 4; // sits in a line but has lines of its own
const VOID = 8; // has no content or end tag
const FORMATTING = 16; // starts again in the next block when it isn't ended
const SPECIAL = 32; // stops the search for an inline element to end
const ENDS_P = 64;
const SCOPE = 128; // hides the elements around it from the tags inside it
const VERBATIM = 256; // its whitespace is shown
const OPAQUE = 512; // its content isn't tags
const IN_HEAD = 1024;
const TABLE_PART = 2048;
const MARKER = 4096; // unended formatting elements stay outside it, or inside
const NOT_REOPENING = 8192; // doesn't start unended formatting elements again
// Additional set memberships folded into the same 32-bit flag word:
const F_HEADING = 1 << 14;
const F_IMPLIED_END = 1 << 15;
const F_BLOCK_END = 1 << 16;
const F_TABLE_CONTEXT = 1 << 17;
const F_ROW_GROUP = 1 << 18;
const F_IN_TABLE = 1 << 19;
const F_REOPENING = 1 << 20;
const F_SELECT_CONTENT = 1 << 21;
const F_NOT_FOREIGN = 1 << 22;
const F_HOLDS_HTML = 1 << 23;
const F_RUBY_PART = 1 << 24;

// Dense integer IDs for all known HTML / foreign-boundary tag names.
const TAG_ID = new Map();
const TAG_NAME_BY_ID = [""];
const TAG_FLAGS_LIST = [0];

function hashLowerStr(name) {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h | 0;
}

function registerTag(name, flag = 0) {
  let id = TAG_ID.get(name);
  if (id === undefined) {
    id = TAG_NAME_BY_ID.length;
    TAG_ID.set(name, id);
    TAG_NAME_BY_ID.push(name);
    TAG_FLAGS_LIST.push(0);
  }
  TAG_FLAGS_LIST[id] |= flag;
  return id;
}

function addFlags(flag, names) {
  for (const name of names.split(" ")) registerTag(name, flag);
}

addFlags(BLOCK, "html head body address article aside blockquote center dd details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 header hgroup hr legend li listing main menu nav ol optgroup option p plaintext pre search section summary ul xmp table caption colgroup col thead tbody tfoot tr td th");
addFlags(HIDDEN, "script style title link meta base noframes template");
addFlags(ATOM, "select button object video audio marquee applet datalist canvas");
addFlags(VOID, "area base basefont bgsound br col embed frame hr img image input keygen link meta param source track wbr");
addFlags(FORMATTING, "a b big code em font i nobr s small strike strong tt u");
addFlags(SPECIAL, "address applet area article aside base basefont bgsound blockquote body br button caption center col colgroup dd details dir div dl dt embed fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html iframe img input keygen li link listing main marquee menu meta nav noembed noframes noscript object ol p param plaintext pre script search section select source style summary table tbody td template textarea tfoot th thead title tr track ul wbr xmp");
addFlags(ENDS_P, "address article aside blockquote center details dialog dir div dl dd dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li listing main menu nav ol p plaintext pre search section summary table ul xmp");
addFlags(SCOPE, "applet caption html table td th marquee object template");
addFlags(VERBATIM, "pre listing");
addFlags(OPAQUE, "script style title textarea iframe noembed noframes noscript xmp");
addFlags(IN_HEAD, "base basefont bgsound link meta noframes noscript script style template title");
addFlags(TABLE_PART, "caption colgroup col thead tbody tfoot tr td th");
addFlags(MARKER, "applet object marquee template caption td th");
addFlags(NOT_REOPENING, "base basefont bgsound link meta noframes script style template title param source track textarea iframe noembed noscript");
addFlags(F_HEADING, "h1 h2 h3 h4 h5 h6");
addFlags(F_IMPLIED_END, "dd dt li optgroup option p rb rp rt rtc");
addFlags(F_BLOCK_END, "address applet article aside blockquote button center details dialog dir div dl fieldset figcaption figure footer header hgroup listing main marquee menu nav object ol pre search section select summary ul dd dt li p");
addFlags(F_TABLE_CONTEXT, "table thead tbody tfoot tr");
addFlags(F_ROW_GROUP, "thead tbody tfoot");
addFlags(F_IN_TABLE, "script style template form");
addFlags(F_REOPENING, "option optgroup xmp");
addFlags(F_SELECT_CONTENT, "option optgroup hr script template");
addFlags(F_NOT_FOREIGN, "b big blockquote body br center code dd div dl dt em embed font h1 h2 h3 h4 h5 h6 head hr i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup table tt u ul var");
addFlags(F_HOLDS_HTML, "foreignobject desc title annotation-xml mi mo mn ms mtext");
addFlags(F_RUBY_PART, "rb rp rt rtc");

// Register tags checked by exact ID that may not have appeared in a flag list above.
const ID_HTML = registerTag("html");
const ID_HEAD = registerTag("head");
const ID_BODY = registerTag("body");
const ID_FORM = registerTag("form");
const ID_TEMPLATE = registerTag("template");
const ID_TABLE = registerTag("table");
const ID_TR = registerTag("tr");
const ID_TD = registerTag("td");
const ID_TH = registerTag("th");
const ID_COLGROUP = registerTag("colgroup");
const ID_COL = registerTag("col");
const ID_TBODY = registerTag("tbody");
const ID_LI = registerTag("li");
const ID_DD = registerTag("dd");
const ID_DT = registerTag("dt");
const ID_P = registerTag("p");
const ID_BUTTON = registerTag("button");
const ID_OL = registerTag("ol");
const ID_UL = registerTag("ul");
const ID_OPTION = registerTag("option");
const ID_OPTGROUP = registerTag("optgroup");
const ID_HR = registerTag("hr");
const ID_SELECT = registerTag("select");
const ID_A = registerTag("a");
const ID_NOBR = registerTag("nobr");
const ID_RUBY = registerTag("ruby");
const ID_BR = registerTag("br");
const ID_FRAMESET = registerTag("frameset");
const ID_PLAINTEXT = registerTag("plaintext");
const ID_FRAME = registerTag("frame");
const ID_INPUT = registerTag("input");
const ID_SVG = registerTag("svg");
const ID_MATH = registerTag("math");
const ID_NOSCRIPT = registerTag("noscript");
const ID_SCRIPT = registerTag("script");
const ID_STYLE = registerTag("style");
const ID_DIV = registerTag("div");
const ID_ADDRESS = registerTag("address");

const NUM_KNOWN = TAG_NAME_BY_ID.length;
const TAG_FLAGS = new Int32Array(TAG_FLAGS_LIST);

// Open-addressed hash table for O(1) zero-allocation lookup of all known HTML tags (100% 32-bit SMI, no Map/HeapNumber).
const HT_SIZE = 512;
const HT_MASK = HT_SIZE - 1;
const HT_HASH = new Int32Array(HT_SIZE);
const HT_ID = new Int16Array(HT_SIZE);
const HT_LEN = new Uint8Array(HT_SIZE);
for (let id = 1; id < NUM_KNOWN; id++) {
  const name = TAG_NAME_BY_ID[id];
  const h = hashLowerStr(name);
  let slot = h & HT_MASK;
  while (HT_ID[slot] !== 0) slot = (slot + 1) & HT_MASK;
  HT_HASH[slot] = h;
  HT_ID[slot] = id;
  HT_LEN[slot] = name.length;
}

const SHOWS_SPACE = /\sstyle\s*=[^>]*white-space(?:-collapse)?\s*:\s*(?:pre|break|preserve)/i;
const HIDDEN_INPUT = /\stype\s*=\s*["']?hidden["'\s/>]/i;

// Past this many open elements the rest stays as it is: finding what a tag
// ends takes ever longer, and browsers stop nesting long before it.
const MAX_OPEN = 1000;

const isSpace = (c) => c === 32 || c === 10 || c === 9 || c === 13 || c === 12;
const isLetter = (c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90);

const NAME_STOP_ASCII = new Uint8Array(128);
NAME_STOP_ASCII[9] = NAME_STOP_ASCII[10] = NAME_STOP_ASCII[11] = NAME_STOP_ASCII[12] = NAME_STOP_ASCII[13] = NAME_STOP_ASCII[32] = 1;
NAME_STOP_ASCII[47] = NAME_STOP_ASCII[62] = 1;

/** Whether a tag, a comment or the like starts at `i`. */
function startsTag(text, i) {
  if (text.charCodeAt(i) !== 60) return false;
  const next = text.charCodeAt(i + 1);
  return (next >= 97 && next <= 122) || (next >= 65 && next <= 90) || next === 33 || next === 63 || (next === 47 && i + 2 < text.length);
}

/** Where the comment at `i` ends. */
export function commentEnd(text, i) {
  const c4 = text.charCodeAt(i + 4);
  if (c4 === 62) return i + 5; // <!-->
  if (c4 === 45 && text.charCodeAt(i + 5) === 62) return i + 6; // <!--->
  const n = text.length;
  let p = i + 4;
  while (p < n) {
    const dash = text.indexOf("--", p);
    if (dash < 0) return n;
    const after = text.charCodeAt(dash + 2);
    if (after === 62) return dash + 3; // -->
    if (after === 33 && text.charCodeAt(dash + 3) === 62) return dash + 4; // --!>
    p = dash + 1;
  }
  return n;
}

/** Where the tag whose name ends at `i` ends, or -1 when the text ends first. A `>` in a quoted value doesn't end it. */
export function tagEnd(text, i, onValue = null) {
  const n = text.length;
  if (!onValue && i < n && text.charCodeAt(i) === 62) return i + 1;
  let value = false; // right after a name's `=`
  let name = false; // in or right after an attribute's name
  for (; i < n; i++) {
    const c = text.charCodeAt(i);
    if (c === 62) return i + 1;
    if (c <= 32 && (c === 32 || c === 10 || c === 9 || c === 13 || c === 12)) continue;
    if (value) {
      value = name = false;
      if (c === 34 || c === 39) {
        const from = i + 1;
        i = text.indexOf(c === 34 ? '"' : "'", from);
        if (i < 0) return -1;
        if (onValue) onValue(from, i);
      } else {
        const from = i;
        while (i < n) {
          const ch = text.charCodeAt(i);
          if (ch === 62 || (ch <= 32 && (ch === 32 || ch === 10 || ch === 9 || ch === 13 || ch === 12))) break;
          i++;
        }
        if (onValue) onValue(from, i);
        i--;
      }
    } else if (c === 61 && name) value = true;
    else name = c !== 47;
  }
  return -1;
}

// Fast tagEnd variant for readHtml that also records whether `=` and a `style=` attr were seen.
let lastTagHasEq = false;
let lastTagHasStyle = false;
function tagEndFast(text, i) {
  const n = text.length;
  if (i < n && text.charCodeAt(i) === 62) {
    lastTagHasEq = false;
    lastTagHasStyle = false;
    return i + 1;
  }
  let value = false;
  let name = false;
  let nameStart = -1;
  let nameEnd = -1;
  let hasEq = false;
  let hasStyle = false;
  for (; i < n; i++) {
    const c = text.charCodeAt(i);
    if (c === 62) {
      lastTagHasEq = hasEq;
      lastTagHasStyle = hasStyle;
      return i + 1;
    }
    if (c <= 32 && (c === 32 || c === 10 || c === 9 || c === 13 || c === 12)) {
      if (name && nameEnd < 0) nameEnd = i;
      continue;
    }
    if (value) {
      value = name = false;
      nameStart = nameEnd = -1;
      if (c === 34 || c === 39) {
        const q = c;
        let p = i + 1;
        const fast = p + 64 < n ? p + 64 : n;
        while (p < fast && text.charCodeAt(p) !== q) p++;
        if (p === fast && p < n) {
          p = text.indexOf(q === 34 ? '"' : "'", p);
          if (p < 0) return -1;
        } else if (p >= n) {
          return -1;
        }
        i = p;
      } else {
        while (i < n) {
          const ch = text.charCodeAt(i);
          if (ch === 62 || (ch <= 32 && (ch === 32 || ch === 10 || ch === 9 || ch === 13 || ch === 12))) break;
          i++;
        }
        i--;
      }
    } else if (c === 61 && name) {
      value = true;
      hasEq = true;
      if (!hasStyle) {
        const end = nameEnd >= 0 ? nameEnd : i;
        if (end - nameStart === 5 && matchesAsciiCI(text, nameStart, "style")) hasStyle = true;
      }
    } else if (c === 47) {
      name = false;
      nameStart = nameEnd = -1;
    } else {
      if (!name || nameEnd >= 0) {
        name = true;
        nameStart = i;
        nameEnd = -1;
      }
    }
  }
  return -1;
}

function isTagDelim(c) {
  return c === 62 || c === 47 || c === 32 || (c >= 9 && c <= 13) || (c >= 128 && /\s/.test(String.fromCharCode(c)));
}

function matchesAsciiCI(text, at, lower) {
  const len = lower.length;
  if (at + len > text.length) return false;
  for (let k = 0; k < len; k++) {
    let c = text.charCodeAt(at + k);
    if (c >= 65 && c <= 90) c += 32;
    if (c !== lower.charCodeAt(k)) return false;
  }
  return true;
}

/** Where the end tag that ends the opaque element `name`, whose content is at `i`, starts; the end of the text when there is none. */
export function contentEnd(text, i, name) {
  const n = text.length;
  const nameLen = name.length;
  if (name === "script") {
    let escaped = false;
    let nested = false;
    let p = i;
    while (p < n) {
      if (!escaped) {
        const lt = text.indexOf("<", p);
        if (lt < 0) return n;
        const c1 = text.charCodeAt(lt + 1);
        if (c1 === 47) { // </script
          if (lt + 8 < n && matchesAsciiCI(text, lt + 2, "script") && isTagDelim(text.charCodeAt(lt + 8))) {
            return lt;
          }
          p = lt + 2;
        } else if (c1 === 33 && text.charCodeAt(lt + 2) === 45 && text.charCodeAt(lt + 3) === 45) { // <!--
          escaped = true;
          p = lt + 2; // `<!-->` ends itself
        } else {
          p = lt + 1;
        }
      } else {
        // Inside `<!--`: look for `-->`, `<script`, `</script`, or `<!--`.
        const lt = text.indexOf("<", p);
        const close = text.indexOf("-->", p);
        if (close >= 0 && (lt < 0 || close < lt)) {
          escaped = false;
          nested = false;
          p = close + 3;
          continue;
        }
        if (lt < 0) return n;
        const c1 = text.charCodeAt(lt + 1);
        if (c1 === 47) {
          if (lt + 8 < n && matchesAsciiCI(text, lt + 2, "script") && isTagDelim(text.charCodeAt(lt + 8))) {
            if (nested) {
              nested = false;
              p = lt + 8;
            } else {
              return lt;
            }
          } else {
            p = lt + 2;
          }
        } else if (c1 === 115 || c1 === 83) { // <script
          if (lt + 7 < n && matchesAsciiCI(text, lt + 1, "script") && isTagDelim(text.charCodeAt(lt + 7))) {
            nested = true;
            p = lt + 7;
          } else {
            p = lt + 2;
          }
        } else if (c1 === 33 && text.charCodeAt(lt + 2) === 45 && text.charCodeAt(lt + 3) === 45) {
          p = lt + 4;
        } else {
          p = lt + 1;
        }
      }
    }
    return n;
  }

  let p = i;
  while (p < n) {
    const lt = text.indexOf("</", p);
    if (lt < 0) return n;
    const after = lt + 2 + nameLen;
    if (after < n && matchesAsciiCI(text, lt + 2, name) && isTagDelim(text.charCodeAt(after))) {
      return lt;
    }
    p = lt + 2;
  }
  return n;
}

const METADATA = /<!--[^]*?-->|<style(?=[\s/>])[^>]*>[^]*?<\/style\s*>|<(?:link|meta)(?=[\s/>])[^>]*>|[\t-\r ]+/gi;
const isMetadata = (code) => !code.replace(METADATA, "");

/** Whether something that starts in `code` doesn't end in it. */
function leaksOut(code) {
  const mark = /<!--|<(script|style|title|textarea|iframe|noembed|noframes|xmp|plaintext)(?=[\s/>])/gi;
  for (let match; (match = mark.exec(code)); ) {
    const end = match[1] ? contentEnd(code, mark.lastIndex, match[1].toLowerCase()) : commentEnd(code, match.index);
    if (end === code.length && !(!match[1] && /--!?>$/.test(code))) return true;
    mark.lastIndex = end;
  }
  return false;
}

// Module-level output slots for zero-allocation tag name scanning.
let scannedEnd = 0;

/**
 * Scans an HTML tag name starting at `from` and returns its dense integer ID
 * (setting `scannedEnd` to the index past the name). All known HTML tags
 * resolve through the flat open-addressed hash table with zero string allocation.
 * When `allocateUnknown` is false, unknown tags return 0 without touching `unknownMap`.
 */
function scanTagId(text, from, unknownMap, nextUnknown, allocateUnknown = true) {
  const n = text.length;
  let p = from;
  let h = 2166136261;
  let allAscii = true;
  while (p < n) {
    const c = text.charCodeAt(p);
    if (c < 128) {
      if (NAME_STOP_ASCII[c]) break;
      const lc = c >= 65 && c <= 90 ? c + 32 : c;
      h = Math.imul(h ^ lc, 16777619);
    } else {
      if (/\s/.test(text[p])) break;
      allAscii = false;
    }
    p++;
  }
  scannedEnd = p;
  const len = p - from;
  if (allAscii && len > 0) {
    const hi = h | 0;
    let slot = hi & HT_MASK;
    for (;;) {
      const id = HT_ID[slot];
      if (id === 0) break;
      if (HT_HASH[slot] === hi && HT_LEN[slot] === len && matchesAsciiCI(text, from, TAG_NAME_BY_ID[id])) {
        return id;
      }
      slot = (slot + 1) & HT_MASK;
    }
  }
  if (!allocateUnknown) return 0;
  const lower = text.slice(from, p).toLowerCase();
  let id = unknownMap.get(lower);
  if (id === undefined) {
    id = nextUnknown.id++;
    unknownMap.set(lower, id);
  }
  return id;
}

const foreignOpen = [];

/** Where the SVG or MathML element at `i` ends, or -1 when that isn't clear. */
function foreignEnd(text, i, unknownMap, nextUnknown) {
  const n = text.length;
  foreignOpen.length = 0;
  let html = 0; // how many elements around hold HTML

  while (i < n) {
    let lt = i;
    const fast = lt + 64 < n ? lt + 64 : n;
    while (lt < fast && text.charCodeAt(lt) !== 60) lt++;
    if (lt === fast && lt < n) lt = text.indexOf("<", lt);
    if (lt < 0 || lt >= n) break;
    i = lt;
    const c1 = text.charCodeAt(i + 1);
    if (c1 === 33) {
      if (text.charCodeAt(i + 2) === 45 && text.charCodeAt(i + 3) === 45) {
        i = commentEnd(text, i);
        continue;
      }
      if (text.startsWith("<![CDATA[", i)) {
        if (html) return -1;
        i = past(text, "]]>", i);
        continue;
      }
    }
    const isEnd = c1 === 47;
    const nameAt = i + (isEnd ? 2 : 1);
    if (!isLetter(text.charCodeAt(nameAt))) {
      i++;
      continue;
    }
    // Check known tags first without allocating strings for self-closing unknown SVG tags like `<path .../>`.
    let id = scanTagId(text, nameAt, unknownMap, nextUnknown, false);
    const nameEnd = scannedEnd;
    i = tagEndFast(text, nameEnd);
    if (i < 0) break;
    const fl = id > 0 && id < NUM_KNOWN ? TAG_FLAGS[id] : 0;
    if (isEnd) {
      if (id === 0) {
        const lower = text.slice(nameAt, nameEnd).toLowerCase();
        id = unknownMap.get(lower) ?? -1;
      }
      if (foreignOpen.pop() !== id) return -1;
      if (fl & F_HOLDS_HTML) html--;
      if (foreignOpen.length === 0) return i;
      continue;
    }
    if (!html && (fl & F_NOT_FOREIGN)) return -1;
    if (html && (fl & OPAQUE)) {
      const end = contentEnd(text, i, TAG_NAME_BY_ID[id]);
      if (end === n) break;
      i = past(text, ">", end);
      continue;
    }
    if (html && (fl & VOID)) continue;
    if (text.charCodeAt(i - 2) === 47 && !(html && (fl & F_NOT_FOREIGN))) {
      if (foreignOpen.length === 0) return i;
      continue;
    }
    if (id === 0) {
      const lower = text.slice(nameAt, nameEnd).toLowerCase();
      id = unknownMap.get(lower);
      if (id === undefined) {
        id = nextUnknown.id++;
        unknownMap.set(lower, id);
      }
    }
    foreignOpen.push(id);
    if (fl & F_HOLDS_HTML) html++;
  }
  return n;
}

/** `ranges` with those that overlap made one. */
function merged(ranges) {
  const apart = [];
  for (const [first, last] of ranges.sort((a, b) => a[0] - b[0])) {
    const before = apart.at(-1);
    if (before && first <= before[1]) before[1] = Math.max(before[1], last);
    else apart.push([first, last]);
  }
  return apart;
}

function growU8(arr, cap) {
  const next = new Uint8Array(cap);
  next.set(arr);
  return next;
}

function growU16(arr, cap) {
  const next = new Uint16Array(cap);
  next.set(arr);
  return next;
}

function growI32(arr, cap) {
  const next = new Int32Array(cap);
  next.set(arr);
  return next;
}

/**
 * The tokens of `text`, without the whitespace between them, as parallel
 * typed arrays (plus `count`):
 * - `kinds`, `from` and `to`, and `flags`, those of its element.
 * - `owner`: the start tag of the element it is in; for an end tag, its own
 *   element's; -1 when there is none.
 * - `holds`: for a start tag, whether a block-level element is inside, other
 *   than in an ATOM.
 * - `content`: for a RAW token, where its content starts and ends.
 * `tagless` has the tokens ahead of which an inline element starts or ends
 * without a tag. `fixed` says of each token, and of the end, whether the
 * whitespace ahead of it must stay as it is. `rootHolds` is `holds` for what
 * is in no element.
 */
export function readHtml(text) {
  const n = text.length;
  let cap = Math.max(64, n >> 3);
  let kinds = new Uint8Array(cap);
  let from = new Int32Array(cap);
  let to = new Int32Array(cap);
  let flags = new Uint16Array(cap);
  let owner = new Int32Array(cap);
  let holds = new Uint8Array(cap);
  let fixed = new Uint8Array(cap + 1);
  let count = 0;

  const content = new Map();
  const fixedRanges = []; // more of them, found later: first and past the last
  let rootHolds = false;

  // Open element stack stored in flat typed arrays.
  let sCap = 128;
  let stackIds = new Int32Array(sCap);
  let starts = new Int32Array(sCap);
  let states = new Int32Array(sCap);
  let sp = 0;

  // Open element counts: flat Int32Array for all known HTML tags, lazy Map only for custom/unknown tags.
  const knownCounts = new Int32Array(NUM_KNOWN);
  let unknownCounts = null;
  let unknownMap = null;
  const nextUnknown = { id: NUM_KNOWN };

  // Unended formatting elements: positive tag ID, or -1 for each open MARKER.
  const unended = [];
  let keeper = -1; // the start tag of the element whose whitespace is shown
  let hasRoot = false;
  let hasHead = false;
  let hasBody = false;
  let hasForm = false;
  let hasDoctype = false;
  let headLeaks = false;
  let stopped = false;
  let isFixed = false;
  const tagless = new Set();
  const fixing = [];

  const isOpen = (id) => (id < NUM_KNOWN ? knownCounts[id] > 0 : (unknownCounts?.get(id) ?? 0) > 0);
  const topId = () => (sp > 0 ? stackIds[sp - 1] : 0);
  const topState = () => (sp > 0 ? states[sp - 1] : 0);

  function push(id, start, state) {
    if (sp >= sCap) {
      sCap *= 2;
      stackIds = growI32(stackIds, sCap);
      starts = growI32(starts, sCap);
      states = growI32(states, sCap);
    }
    stackIds[sp] = id;
    starts[sp] = start;
    states[sp] = state;
    sp++;
    if (id < NUM_KNOWN) knownCounts[id]++;
    else {
      if (!unknownCounts) unknownCounts = new Map();
      unknownCounts.set(id, (unknownCounts.get(id) ?? 0) + 1);
    }
    if (state & MARKER) unended.push(-1);
  }

  /** Takes the element at `at` off the list of open ones, and leaves those inside it. */
  function remove(at) {
    const id = stackIds[at];
    const state = states[at];
    if (id < NUM_KNOWN) knownCounts[id]--;
    else unknownCounts.set(id, unknownCounts.get(id) - 1);
    if (starts[at] === keeper && keeper >= 0) keeper = -1;
    sp--;
    for (let k = at; k < sp; k++) {
      stackIds[k] = stackIds[k + 1];
      starts[k] = starts[k + 1];
      states[k] = states[k + 1];
    }
    if (state & MARKER) unended.length = unended.lastIndexOf(-1);
  }

  /** Notes that the inline element at `at` ends without an end tag, so after the whitespace ahead of the token being read. */
  function noteCut(at) {
    if (!(states[at] & (BLOCK | HIDDEN)) && (starts[at] < 0 || (states[at] & ATOM) || !holds[starts[at]])) {
      tagless.add(count);
    }
  }

  /** Ends the elements from `at` on. Only the first has an end tag, if `ended`. */
  function endFrom(at, ended = true) {
    let rLen = 0;
    let restart = null;
    while (sp > at) {
      const last = sp - 1;
      const id = stackIds[last];
      const st = states[last];
      const isTarget = ended && last === at;
      if (!isTarget) noteCut(last);
      if (st & MARKER) {
        rLen = 0;
      } else if ((st & FORMATTING) && !isTarget) {
        if (!restart) restart = [];
        restart[rLen++] = id;
      }
      // Fast pop of last element (no shift needed since last === sp - 1).
      if (id < NUM_KNOWN) knownCounts[id]--;
      else unknownCounts.set(id, unknownCounts.get(id) - 1);
      if (starts[last] === keeper && keeper >= 0) keeper = -1;
      sp = last;
      if (st & MARKER) unended.length = unended.lastIndexOf(-1);
    }
    if (rLen > 0) {
      for (let k = rLen - 1; k >= 0; k--) unended.push(restart[k]);
    }
  }

  function findIdInScope(targetId) {
    if (!isOpen(targetId)) return -1;
    for (let at = sp - 1; at >= 0; at--) {
      if (stackIds[at] === targetId) return at;
      if (states[at] & SCOPE) return -1;
    }
    return -1;
  }

  function findIdStopMask(targetId, stopMask) {
    if (!isOpen(targetId)) return -1;
    for (let at = sp - 1; at >= 0; at--) {
      if (stackIds[at] === targetId) return at;
      if (states[at] & stopMask) return -1;
    }
    return -1;
  }

  function findP() {
    if (knownCounts[ID_P] <= 0) return -1;
    for (let at = sp - 1; at >= 0; at--) {
      const id = stackIds[at];
      if (id === ID_P) return at;
      if (id === ID_BUTTON || (states[at] & SCOPE)) return -1;
    }
    return -1;
  }

  function endP() {
    const at = findP();
    if (at >= 0) endFrom(at, false);
  }

  /** Starts the unended formatting elements again, ahead of the token being read. */
  function reopen() {
    if (unended.length === 0) return;
    const cut = unended.lastIndexOf(-1) + 1;
    if (cut >= unended.length) return;
    const items = unended.splice(cut);
    for (let k = 0; k < items.length; k++) {
      const id = items[k];
      push(id, ~count, id < NUM_KNOWN ? TAG_FLAGS[id] : 0);
      tagless.add(count);
    }
  }

  function lastRealStart() {
    for (let at = sp - 1; at >= 0; at--) {
      if (starts[at] >= 0) return starts[at];
    }
    return -1;
  }

  /** Adds a token; the last one, of all that is left, when the rest can't be read. */
  function add(kind, start, end, state = 0, parent = -2) {
    if (parent === -2) parent = lastRealStart();
    if (count >= cap) {
      cap *= 2;
      kinds = growU8(kinds, cap);
      from = growI32(from, cap);
      to = growI32(to, cap);
      flags = growU16(flags, cap);
      owner = growI32(owner, cap);
      holds = growU8(holds, cap);
      fixed = growU8(fixed, cap + 1);
    }
    kinds[count] = stopped ? EMPTY : kind;
    from[count] = start;
    to[count] = stopped ? n : end;
    flags[count] = stopped ? 0 : state & 0xffff;
    owner[count] = parent;
    holds[count] = 0;
    fixed[count] = stopped || isFixed ? 1 : 0;
    count++;
  }

  /** Marks the open elements as holding a block-level element. */
  function hold() {
    for (let at = sp - 1; at >= 0; at--) {
      const st = starts[at];
      if (st < 0) continue;
      if (holds[st]) return;
      holds[st] = 1;
      if (states[at] & (ATOM | HIDDEN)) return;
    }
    rootHolds = true;
  }

  /** Fixes the whitespace in the open element at `at`, up to where it ends. */
  function fixInside(at) {
    const st = starts[at];
    if (st < 0) stopped = true;
    if (stopped || fixing.includes(st)) return;
    fixing.push(st);
    fixedRanges.push([st + 1, count]);
    isFixed = true;
  }

  function lastIndexOfStack(targetId) {
    for (let at = sp - 1; at >= 0; at--) if (stackIds[at] === targetId) return at;
    return -1;
  }

  /** Content that doesn't belong in a table is moved ahead of it, into the line there if there is one. */
  function misplace() {
    const at = lastIndexOfStack(ID_TABLE);
    if (at < 0) {
      stopped = true;
      return;
    }
    if (starts[at] >= 0) flags[starts[at]] = ATOM;
    fixInside(at);
  }

  /** Ends the formatting element `id`: whether it did, or null when blocks inside it are still open. */
  function endFormatting(id) {
    const at = lastIndexOfStack(id);
    if (at < 0) {
      const last = unended.lastIndexOf(id);
      if (last > unended.lastIndexOf(-1)) unended.splice(last, 1);
      return false;
    }
    let block = -1;
    let blocks = 0;
    for (let k = sp - 1; k > at; k--) {
      if (states[k] & SCOPE) return false;
      if (states[k] & SPECIAL) {
        if (block < 0) block = k;
        blocks++;
      }
    }
    if (block < 0) {
      endFrom(at);
      return true;
    }
    if (blocks > 6) stopped = true;
    if (starts[at] >= 0) holds[starts[at]] = 0;
    fixedRanges.push([starts[at] < 0 ? ~starts[at] : starts[at] + 1, count + 1]);
    endFrom(block + 1, false);
    for (let k = block - 1; k >= at; k--) if (k === at || !(states[k] & (SPECIAL | FORMATTING))) remove(k);
    return null;
  }

  function endAt(at) {
    const start = starts[at];
    endFrom(at);
    return start;
  }

  function endTag(id, fl) {
    if (fl & FORMATTING) {
      const at = lastIndexOfStack(id);
      const start = at >= 0 ? starts[at] : -1;
      const ended = endFormatting(id);
      return ended === null ? -1 : ended ? start : null;
    }
    if (fl & F_HEADING) {
      for (let at = sp - 1; at >= 0; at--) {
        if (states[at] & F_HEADING) return endAt(at);
        if (states[at] & SCOPE) return null;
      }
      return null;
    }
    if (id === ID_FORM && knownCounts[ID_TEMPLATE] === 0) {
      const at = findIdInScope(ID_FORM);
      hasForm = false;
      if (at < 0) return null;
      while (sp - 1 > at && (states[sp - 1] & F_IMPLIED_END)) endFrom(sp - 1, false);
      if (sp - 1 === at) return endAt(at);
      remove(at);
      return null;
    }
    if (id === ID_LI) {
      if (knownCounts[ID_LI] <= 0) return null;
      for (let at = sp - 1; at >= 0; at--) {
        const oid = stackIds[at];
        if (oid === ID_LI) return endAt(at);
        if (oid === ID_OL || oid === ID_UL || (states[at] & SCOPE)) return null;
      }
      return null;
    }
    if (id === ID_P) {
      const at = findP();
      return at < 0 ? null : endAt(at);
    }
    if ((fl & TABLE_PART) || id === ID_TABLE) {
      if (!isOpen(id)) return null;
      for (let at = sp - 1; at >= 0; at--) {
        const oid = stackIds[at];
        if (oid === id) return endAt(at);
        if (oid === ID_TABLE || oid === ID_TEMPLATE) return null;
      }
      return null;
    }
    if (id === ID_TEMPLATE) {
      const at = lastIndexOfStack(ID_TEMPLATE);
      return at < 0 ? null : endAt(at);
    }
    if (id === ID_HEAD) {
      if (topId() !== ID_HEAD) return null;
      const at = findIdInScope(ID_HEAD);
      return at < 0 ? null : endAt(at);
    }
    if (fl & F_BLOCK_END) {
      const at = findIdInScope(id);
      return at < 0 ? null : endAt(at);
    }
    const at = findIdStopMask(id, SPECIAL);
    return at < 0 ? null : endAt(at);
  }

  function makeRoom(id, state) {
    if (topId() === ID_HEAD && !(state & IN_HEAD)) endFrom(sp - 1, false);
    if (state & TABLE_PART) {
      let at = -1;
      for (let k = sp - 1; k >= 0; k--) {
        if (stackIds[k] === ID_TABLE || stackIds[k] === ID_TEMPLATE) {
          at = k;
          break;
        }
      }
      if (at < 0) return false;
      if (stackIds[at] === ID_TEMPLATE) {
        stopped = true;
        return true;
      }
      const isRowOrCell = id === ID_TR || id === ID_TD || id === ID_TH;
      const isCell = id === ID_TD || id === ID_TH;
      let cutAt = -1;
      for (let k = sp - 1; k >= 0; k--) {
        const oid = stackIds[k];
        if (
          oid === ID_TABLE ||
          ((states[k] & F_ROW_GROUP) && isRowOrCell) ||
          (oid === ID_TR && isCell) ||
          (oid === ID_COLGROUP && id === ID_COL)
        ) {
          cutAt = k;
          break;
        }
      }
      endFrom(cutAt + 1, false);
      if (id === ID_COL && topId() === ID_TABLE) push(ID_COLGROUP, ~count, TAG_FLAGS[ID_COLGROUP]);
      if (isRowOrCell && topId() === ID_TABLE) push(ID_TBODY, ~count, TAG_FLAGS[ID_TBODY]);
      if (isCell && topId() !== ID_TR) push(ID_TR, ~count, TAG_FLAGS[ID_TR]);
      return true;
    }
    if (topId() === ID_COLGROUP && id !== ID_TEMPLATE) endFrom(sp - 1, false);
    const isItem = id === ID_LI || id === ID_DD || id === ID_DT;
    if ((state & ENDS_P) && !isItem && (id !== ID_TABLE || hasDoctype)) endP();
    if ((state & F_HEADING) && (topState() & F_HEADING)) endFrom(sp - 1, false);
    if (isItem) {
      let at = -1;
      if (id === ID_LI) {
        for (let k = sp - 1; k >= 0; k--) {
          const oid = stackIds[k];
          if (oid === ID_LI) { at = k; break; }
          if ((states[k] & SPECIAL) && oid !== ID_P && oid !== ID_DIV && oid !== ID_ADDRESS) break;
        }
      } else {
        for (let k = sp - 1; k >= 0; k--) {
          const oid = stackIds[k];
          if (oid === ID_DD || oid === ID_DT) { at = k; break; }
          if ((states[k] & SPECIAL) && oid !== ID_P && oid !== ID_DIV && oid !== ID_ADDRESS) break;
        }
      }
      if (at >= 0) endFrom(at, false);
      endP();
    }
    if (id === ID_OPTION || id === ID_OPTGROUP) {
      if (topId() === ID_OPTION) endFrom(sp - 1, false);
      if (id === ID_OPTGROUP && topId() === ID_OPTGROUP) endFrom(sp - 1, false);
    }
    if (id === ID_HR && knownCounts[ID_SELECT] > 0) {
      while (topId() === ID_OPTION || topId() === ID_OPTGROUP) endFrom(sp - 1, false);
    }
    if (id === ID_BUTTON) {
      const at = findIdInScope(ID_BUTTON);
      if (at >= 0) endFrom(at, false);
    }
    if (id === ID_A || id === ID_NOBR) {
      const at = lastIndexOfStack(id);
      if (at < 0) endFormatting(id);
      else {
        let markerAt = -1;
        for (let k = sp - 1; k >= 0; k--) {
          if (states[k] & MARKER) { markerAt = k; break; }
        }
        if (at > markerAt) {
          noteCut(at);
          if (endFormatting(id) === false && id === ID_A) remove(at);
        }
      }
    }
    if (id === ID_TABLE && (topState() & F_TABLE_CONTEXT)) endFrom(lastIndexOfStack(ID_TABLE), false);
    if ((state & F_RUBY_PART) && knownCounts[ID_RUBY] > 0) {
      while (topState() & F_RUBY_PART) endFrom(sp - 1, false);
    }
    return true;
  }

  let i = 0;
  while (!stopped && i < n) {
    const gap = i;
    if (text.charCodeAt(i) <= 32) {
      while (i < n) {
        const c = text.charCodeAt(i);
        if (c === 32 || c === 10 || c === 9 || c === 13 || c === 12) i++;
        else break;
      }
    }
    if (fixing.length > 0) {
      while (fixing.length > 0) {
        const topFix = fixing[fixing.length - 1];
        let present = false;
        for (let k = sp - 1; k >= 0; k--) {
          if (starts[k] === topFix) { present = true; break; }
        }
        if (present) break;
        fixing.pop();
      }
    }
    const pending = unended.length > 0 && unended[unended.length - 1] !== -1;
    isFixed = keeper >= 0 || pending || fixing.length > 0;
    if (pending && i > gap && !(topState() & F_TABLE_CONTEXT)) reopen();
    if (i >= n) break;
    if (sp > MAX_OPEN) {
      stopped = true;
      add(EMPTY, i, i);
      break;
    }

    const start = i;
    const c0 = text.charCodeAt(i);
    if (c0 !== 60 || !startsTag(text, i)) {
      let end = i + 1;
      const fastEnd = end + 48 < n ? end + 48 : n;
      while (end < fastEnd && text.charCodeAt(end) !== 60) end++;
      if (end === fastEnd && end < n) end = text.indexOf("<", end);
      else if (end >= n) end = -1;
      while (end >= 0 && !startsTag(text, end)) end = text.indexOf("<", end + 1);
      if (end < 0) end = n;
      while (end > start && isSpace(text.charCodeAt(end - 1))) end--;
      i = end;
      const tid = topId();
      if (tid === ID_HEAD || tid === ID_COLGROUP) endFrom(sp - 1, false);
      if (topState() & F_TABLE_CONTEXT) misplace();
      else if (pending || unended.length > 0) reopen();
      hasRoot = hasBody = true;
      add(TEXT, start, end);
      continue;
    }

    const next = text.charCodeAt(i + 1);
    const isEnd = next === 47;
    if (next === 33 || next === 63 || (isEnd && !isLetter(text.charCodeAt(i + 2)))) {
      if (next === 33 && text.charCodeAt(i + 2) === 45 && text.charCodeAt(i + 3) === 45) i = commentEnd(text, i);
      else i = past(text, ">", i + 1);
      if (!hasRoot && next === 33 && matchesAsciiCI(text, start, "<!doctype")) hasDoctype = true;
      add(isEnd && i === start + 3 ? IGNORED : COMMENT, start, i);
      continue;
    }

    if (!unknownMap) unknownMap = new Map();
    const id = scanTagId(text, i + (isEnd ? 2 : 1), unknownMap, nextUnknown);
    i = tagEndFast(text, scannedEnd);
    if (i < 0) {
      i = n;
      add(EMPTY, start, i);
      break;
    }

    let state = id < NUM_KNOWN ? TAG_FLAGS[id] : 0;

    if (isEnd) {
      if (id === ID_BODY || id === ID_HTML) {
        let at = -1;
        for (let k = 0; k < sp; k++) {
          if (stackIds[k] === id) { at = k; break; }
        }
        add(END, start, i, BLOCK, at < 0 ? -1 : starts[at]);
        continue;
      }
      if (id === ID_BR || (id === ID_P && findP() < 0)) {
        if (topState() & F_TABLE_CONTEXT) misplace();
        if (id === ID_BR) reopen();
        else hold();
        add(EMPTY, start, i, id === ID_P ? BLOCK : 0);
        continue;
      }
      const its = endTag(id, state);
      if (its === null) add(IGNORED, start, i);
      else if (its < 0) add(EMPTY, start, i, state & BLOCK);
      else add(CLOSE, start, i, id === ID_HEAD && headLeaks ? 0 : flags[its], its);
      continue;
    }

    const inTemplate = knownCounts[ID_TEMPLATE] > 0;
    if (id === ID_HTML || id === ID_HEAD || id === ID_BODY) {
      const ignored = inTemplate || (id === ID_HTML ? hasRoot : id === ID_HEAD ? hasHead || hasBody : hasBody);
      hasRoot = true;
      if (id === ID_BODY && !ignored) hasBody = true;
      if (id !== ID_HTML && !ignored) hasHead = true;
      if (!ignored && id === ID_BODY && topId() === ID_HEAD) endFrom(sp - 1, false);
      if (ignored) {
        add(IGNORED, start, i);
        continue;
      }
      hold();
      add(OPEN, start, i, headLeaks ? 0 : state);
      push(id, count - 1, state);
      continue;
    }
    hasRoot = true;
    if (!(state & IN_HEAD)) hasBody = true;

    if (id === ID_FRAMESET || id === ID_PLAINTEXT) {
      stopped = true;
      add(EMPTY, start, i);
      continue;
    }
    if (id === ID_FRAME || (id === ID_FORM && hasForm && !inTemplate)) {
      add(IGNORED, start, i);
      continue;
    }
    if (knownCounts[ID_SELECT] > 0 && !(state & F_SELECT_CONTENT)) fixInside(lastIndexOfStack(ID_SELECT));
    if (!makeRoom(id, state)) {
      add(IGNORED, start, i);
      continue;
    }
    const inTableItself = (topState() & F_TABLE_CONTEXT) !== 0;
    const belongs =
      (state & (TABLE_PART | F_IN_TABLE)) !== 0 ||
      (id === ID_INPUT && lastTagHasEq && HIDDEN_INPUT.test(text.slice(start, i)));
    if (inTableItself && !belongs) misplace();
    if (!(inTableItself && belongs) && !((state & (BLOCK | NOT_REOPENING)) && !(state & F_REOPENING))) {
      if (unended.length > 0) reopen();
    }
    if ((state & BLOCK) && !stopped) hold();

    if (id === ID_SVG || id === ID_MATH) {
      const end = foreignEnd(text, start, unknownMap, nextUnknown);
      if (end < 0) {
        stopped = true;
        add(EMPTY, start, start);
        continue;
      }
      i = end;
      add(EMPTY, start, i);
    } else if (state & OPAQUE) {
      const tagName = TAG_NAME_BY_ID[id];
      const end = contentEnd(text, i, tagName);
      const inside = [i, end];
      i = end < n ? tagEndFast(text, end + tagName.length + 2) : end;
      if (i < 0) i = n;
      if (id === ID_NOSCRIPT) {
        const inHead = topId() === ID_HEAD;
        const inner = text.slice(inside[0], inside[1]);
        if (inHead && isMetadata(inner)) state |= HIDDEN;
        else if (inHead) headLeaks = true;
        if (leaksOut(inner)) stopped = true;
      }
      add(id === ID_SCRIPT || id === ID_STYLE ? RAW : EMPTY, start, i, state);
      if (kinds[count - 1] === RAW) content.set(count - 1, inside);
    } else if (state & VOID) {
      add(EMPTY, start, i, state);
    } else if (id === ID_FORM && inTableItself) {
      hasForm = true;
      add(EMPTY, start, i, state);
    } else {
      if (id === ID_FORM && !inTemplate) hasForm = true;
      add(OPEN, start, i, state);
      push(id, count - 1, state);
      if (keeper < 0) {
        if (state & VERBATIM) {
          keeper = count - 1;
        } else if (lastTagHasStyle && i - start >= 24 && SHOWS_SPACE.test(text.slice(start, i))) {
          keeper = count - 1;
        }
      }
    }
  }
  for (let at = 0; at < sp; at++) noteCut(at);
  fixed[count] = stopped || isFixed ? 1 : 0;
  if (tagless.size > 0) {
    for (const t of tagless) fixed[t] = 1;
  }
  if (fixedRanges.length > 0) {
    for (const [first, last] of merged(fixedRanges)) fixed.fill(1, first, last);
  }
  return { count, kinds, from, to, flags, owner, holds, content, tagless, fixed, rootHolds };
}
