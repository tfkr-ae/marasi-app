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

/** The character with this code point when it can be shown in its escape's place, else null. */
function shown(code) {
  if (code <= 0x20 || code > 0x10ffff || KEPT.has(code)) return null;
  const char = String.fromCodePoint(code);
  return SEEN.test(char) && !HIDDEN.test(char) ? char : null;
}

// Any escape, so that the backslash of "\\u0627" is read with its own pair.
const ESCAPE = /\\(?:u([dD][89abAB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|[^])/g;

/** `text`, a JSON body, with the escapes of characters that can be shown written out. */
export function showJsonEscapes(text) {
  if (!text.includes("\\u") && !text.includes("\\/")) return text;
  const known = new Map(); // A body uses few different characters.
  return text.replace(ESCAPE, (escape, high, low, unit, at) => {
    if (escape === "\\/" || unit === "002f" || unit === "002F") return text[at - 1] === "<" ? escape : "/";
    if (!high && !unit) return escape;
    let char = known.get(escape);
    if (char === undefined) {
      const code = high ? 0x10000 + ((parseInt(high, 16) - 0xd800) << 10) + parseInt(low, 16) - 0xdc00 : parseInt(unit, 16);
      known.set(escape, (char = shown(code) ?? escape));
    }
    return char;
  });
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
  if (!/&(?:#|[a-z])/i.test(text)) return text;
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
