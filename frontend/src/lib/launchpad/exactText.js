// Two messages' exact bytes as text that Compare can diff line by line: Raw,
// with everything a text would hide spelled out, and Hex. A hex row ends at a
// line feed or when it is full, and has no offset, so one byte more changes
// its own line and not every row after it.
import { decodeBase64Bytes, encodeUtf8 } from "../service/bytes.js";

/** The bytes of each side that Raw and Hex cover. */
export const EXACT_LIMIT = 256 * 1024;

const hex = (byte) => byte.toString(16).padStart(2, "0");

const utf8 = new TextDecoder("utf-8", { ignoreBOM: true });
const SHORT = { "\r": "\\r", "\n": "\\n\n", "\t": "\\t" };
// Control and format characters (a zero-width space, a byte order mark).
const UNSEEN = /[\p{Cc}\p{Cf}]/gu;

function spell(char) {
  const code = char.codePointAt(0);
  return SHORT[char] ?? (code < 0x80 ? `\\x${hex(code)}` : `\\u{${code.toString(16)}}`);
}

// How many bytes the UTF-8 character at `at` takes, 0 when there is none.
function characterLength(bytes, at) {
  const lead = bytes[at];
  if (lead < 0x80) return 1;
  if (lead < 0xc2 || lead > 0xf4) return 0;
  const length = lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
  // The second byte's range leaves out overlong forms, surrogates and
  // anything past U+10FFFF.
  const low = lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80;
  const high = lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf;
  if (!(bytes[at + 1] >= low && bytes[at + 1] <= high)) return 0;
  for (let i = 2; i < length; i++) if ((bytes[at + i] & 0xc0) !== 0x80) return 0;
  return length;
}

/**
 * `bytes` as text: line endings as \r and \n, each \n also starting a line,
 * characters that don't show as \t, \x00 or \u{200b}, and bytes that aren't
 * UTF-8 as \xff.
 */
export function rawText(bytes) {
  let text = "";
  let from = 0;
  const flush = (to) => (text += utf8.decode(bytes.subarray(from, to)).replace(UNSEEN, spell));
  for (let at = 0; at < bytes.length; ) {
    const length = characterLength(bytes, at);
    if (!length) {
      flush(at);
      text += `\\x${hex(bytes[at])}`;
      from = at + 1;
    }
    at += length || 1;
  }
  flush(bytes.length);
  return text;
}

/** `bytes` as rows of up to `perRow` in hex, with their readable characters beside them. */
export function hexText(bytes, perRow = 16) {
  const rows = [];
  let pairs = "";
  let chars = "";
  bytes.forEach((byte, i) => {
    pairs += `${hex(byte)} `;
    chars += byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : "·";
    if (byte !== 0x0a && chars.length < perRow && i < bytes.length - 1) return;
    rows.push(`${pairs.padEnd(perRow * 3)} ${chars}`);
    pairs = chars = "";
  });
  return rows.join("\n");
}

/** A request's bytes as stored, or a response's, or without them its text's; none for no message. */
export const messageBytes = (message) =>
  message?.RawBytes ?? decodeBase64Bytes(message?.StoredBase64) ?? encodeUtf8(message?.Raw);

const sameBytes = (a, b) => a.length === b.length && a.every((byte, i) => byte === b[i]);

/**
 * A reader of two messages (`Request` or `Response` of an entry's details)
 * in `form`: "http", "raw" or "hex", with `perRow` bytes in a hex row. A
 * side without a message is empty. It gives:
 *
 * - `a`, `b`: the texts to compare; null for "http", whose are the messages'.
 * - `cut`: whether they stop at EXACT_LIMIT.
 * - `bytesDiffer`: whether the bytes the form covers differ: all of them for
 *   "http". Texts can be the same when it is true.
 *
 * The page asks on every change of the store, so the last answer is kept.
 */
export function createExactPair() {
  let asked = [];
  let answer = null;
  return (a, b, form, perRow = 16) => {
    const asks = [a, b, form, perRow];
    if (asks.every((value, i) => value === asked[i])) return answer;
    asked = asks;
    answer = readPair(messageBytes(a), messageBytes(b), form, perRow);
    return answer;
  };
}

function readPair(a, b, form, perRow) {
  if (form === "http") return { a: null, b: null, cut: false, bytesDiffer: !sameBytes(a, b) };
  const [shownA, shownB] = [a, b].map((bytes) => bytes.subarray(0, EXACT_LIMIT));
  const text = (bytes) => (form === "hex" ? hexText(bytes, perRow) : rawText(bytes));
  return {
    a: text(shownA),
    b: text(shownB),
    cut: Math.max(a.length, b.length) > EXACT_LIMIT,
    bytesDiffer: !sameBytes(shownA, shownB),
  };
}
