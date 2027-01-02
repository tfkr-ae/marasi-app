// Escapes written out as the characters they stand for, for a text that is
// only read: JSON's "\u0627\u062a" reads as "ات" and "https:\/\/" as
// "https://", and XML's and HTML's "&#1575;" as "ا". The value stays the same. An escape
// whose character has a meaning of its own there, can't be seen or could
// mislead stays: < > & and quotes, the slash of "<\/script>", controls,
// spaces, zero-width characters, text direction overrides and half a
// surrogate pair.
import { HTML_NAMES } from "./htmlNames.js";
import { commentEnd, contentEnd, tagEnd } from "./htmlTokens.js";

const SEEN = /^[\p{L}\p{N}\p{M}\p{P}\p{S}]$/u;
const HIDDEN = /^[\p{Default_Ignorable_Code_Point}\p{Noncharacter_Code_Point}]$/u;
const KEPT = new Set([...'<>&"\\'].map((char) => char.charCodeAt(0)).concat(0xfffd)); // U+FFFD: a character that was lost.

const HEX = new Int8Array(128).fill(-1);
for (let i = 0; i < 10; i++) HEX[48 + i] = i;
for (let i = 0; i < 6; i++) HEX[65 + i] = HEX[97 + i] = 10 + i;

function hex4(text, at) {
  const c0 = text.charCodeAt(at);
  const c1 = text.charCodeAt(at + 1);
  const c2 = text.charCodeAt(at + 2);
  const c3 = text.charCodeAt(at + 3);
  if ((c0 | c1 | c2 | c3) >= 128) return -1;
  const h0 = HEX[c0];
  const h1 = HEX[c1];
  const h2 = HEX[c2];
  const h3 = HEX[c3];
  if ((h0 | h1 | h2 | h3) < 0) return -1;
  return (h0 << 12) | (h1 << 8) | (h2 << 4) | h3;
}

const SHOWN_CACHE = new Map();

/** The character with this code point when it can be shown in its escape's place, else null. */
function shown(code) {
  if (code <= 0x20 || code > 0x10ffff || KEPT.has(code)) return null;
  let cached = SHOWN_CACHE.get(code);
  if (cached !== undefined) return cached;
  const char = String.fromCodePoint(code);
  cached = SEEN.test(char) && !HIDDEN.test(char) ? char : null;
  if (SHOWN_CACHE.size < 4096) SHOWN_CACHE.set(code, cached);
  return cached;
}

/** `text`, a JSON body, with the escapes of characters that can be shown written out. */
export function showJsonEscapes(text) {
  if (!text.includes("\\u") && !text.includes("\\/")) return text;
  const len = text.length;
  const out = [];
  let copied = 0;
  let i = 0;
  while (i < len) {
    const slash = text.indexOf("\\", i);
    if (slash < 0 || slash + 1 >= len) break;
    const next = text.charCodeAt(slash + 1);
    if (next === 47) {
      // `\/`
      if (slash === 0 || text.charCodeAt(slash - 1) !== 60) {
        out.push(text.slice(copied, slash), "/");
        copied = slash + 2;
      }
      i = slash + 2;
    } else if (next === 117 && slash + 5 < len) {
      // `\uXXXX`
      const unit = hex4(text, slash + 2);
      if (unit < 0) {
        i = slash + 2;
        continue;
      }
      if (unit === 0x002f) {
        if (slash === 0 || text.charCodeAt(slash - 1) !== 60) {
          out.push(text.slice(copied, slash), "/");
          copied = slash + 6;
        }
        i = slash + 6;
        continue;
      }
      if (unit >= 0xd800 && unit <= 0xdbff && slash + 11 < len && text.charCodeAt(slash + 6) === 92 && text.charCodeAt(slash + 7) === 117) {
        const low = hex4(text, slash + 8);
        if (low >= 0xdc00 && low <= 0xdfff) {
          const code = 0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00);
          const char = shown(code);
          if (char !== null) {
            out.push(text.slice(copied, slash), char);
            copied = slash + 12;
          }
          i = slash + 12;
          continue;
        }
      }
      const char = shown(unit);
      if (char !== null) {
        out.push(text.slice(copied, slash), char);
        copied = slash + 6;
      }
      i = slash + 6;
    } else {
      // Skip escaped char (`\\`, `\"`, `\n`, etc.) so `\\u0627` stays intact.
      i = slash + 2;
    }
  }
  if (!copied) return text;
  out.push(text.slice(copied));
  return out.join("");
}

// A character reference, or a part of XML that has none.
const REFERENCE = /<!--[^]*?(?:-->|$)|<!\[CDATA\[[^]*?(?:\]\]>|$)|<\?[^]*?(?:\?>|$)|<!DOCTYPE(?:\[[^\]]*\]|[^>[])*>?|&#(?:x([0-9a-fA-F]{1,6})|([0-9]{1,7}));/g;

/** `text`, an XML body, with its numeric references to characters that can be shown written out. */
export function showXmlReferences(text) {
  if (!text.includes("&#")) return text;
  return text.replace(REFERENCE, (part, hex, decimal) => (hex || decimal ? (referred(hex, decimal) ?? part) : part));
}

/** The character of a numeric reference when it can be shown, else null. An apostrophe could end the attribute it stands in. */
function referred(hex, decimal) {
  const code = hex ? parseInt(hex, 16) : parseInt(decimal, 10);
  return code === 0x27 ? null : shown(code);
}

// Where HTML's references aren't read, or not everywhere: comments, tags, and
// `<![CDATA[`, which is one thing in an SVG and another outside.
const HTML_MARK = /<!--|<!\[CDATA\[|<(\/?)([a-zA-Z][^\t-\r />]*)|<[!?/]/g;
const HTML_REFERENCE = /&(?:#(?:[xX]([0-9a-fA-F]{1,6})|([0-9]{1,7}))|([a-zA-Z][a-zA-Z0-9]*));/g;
const NO_REFERENCES = new Set(["script", "style", "iframe", "noembed", "noframes", "noscript", "xmp"]);
const ONLY_TEXT = new Set(["title", "textarea"]);
const OTHER_RULES = new Set(["svg", "math", "select"]); // in which those are read otherwise

/** `text`, an HTML body, with its references to characters that can be shown written out. */
export function showHtmlReferences(text) {
  if (!text.includes("&") || !/&(?:#|[a-z])/i.test(text)) return text;
  const out = [];
  let copied = 0;
  // Writes out the references between two places.
  function show(from, to) {
    HTML_REFERENCE.lastIndex = from;
    for (let match; (match = HTML_REFERENCE.exec(text)) && HTML_REFERENCE.lastIndex <= to; ) {
      const [, hex, decimal, name] = match;
      const char = name ? HTML_NAMES.get(name) : referred(hex, decimal);
      if (!char) continue;
      out.push(text.slice(copied, match.index), char);
      copied = HTML_REFERENCE.lastIndex;
    }
  }
  let at = 0;
  let inside = null; // the element of OTHER_RULES around
  while (at < text.length) {
    HTML_MARK.lastIndex = at;
    const match = HTML_MARK.exec(text);
    show(at, match ? match.index : text.length);
    // From a tag that never ends, nothing shows.
    if (!match || match[0] === "<![CDATA[") break;
    if (match[0] === "<!--") {
      at = commentEnd(text, match.index);
      continue;
    }
    if (!match[2]) {
      // `<!x`, `<?x` and `</ x` are comments up to their `>`.
      at = text.indexOf(">", match.index) + 1 || text.length;
      continue;
    }
    const name = match[2].toLowerCase();
    const values = [];
    at = tagEnd(text, HTML_MARK.lastIndex, (from, to) => values.push(from, to));
    if (at < 0 || name === "plaintext") break;
    for (let i = 0; i < values.length; i += 2) show(values[i], values[i + 1]);
    if (match[1]) {
      if (name === inside) inside = null;
      continue;
    }
    if (OTHER_RULES.has(name)) inside ??= name;
    const only = ONLY_TEXT.has(name);
    if (!only && !NO_REFERENCES.has(name)) continue;
    const end = contentEnd(text, at, name);
    // Markup in one may be markup after all, so it isn't clear where it ends.
    if (inside && text.slice(at, end).includes("<")) break;
    if (only) show(at, end);
    at = end;
  }
  return copied ? out.join("") + text.slice(copied) : text;
}
