// Bytes as hex that is read and typed: two digits a byte, a space between
// bytes and a line break after each row. Space only separates bytes, so two
// digits apart are two unfinished bytes and not one: taking them for one
// would move every digit between them by half a byte.

const CODES = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));
/** `byte` as its two digits. */
export const hexOf = (byte) => CODES[byte];
const DIGITS = new Int8Array(128).fill(-1);
for (let i = 0; i < 16; i++) {
  DIGITS[i.toString(16).charCodeAt(0)] = i;
  DIGITS[i.toString(16).toUpperCase().charCodeAt(0)] = i;
}
/** Whether the character of this code separates bytes. */
export const isSpace = (code) => code === 32 || (code >= 9 && code <= 13);
const digitAt = (text, at) => DIGITS[text.charCodeAt(at)] ?? -1;

// Reads `text` as { bytes }, or { problem } where it isn't whole hex.
function read(text) {
  const bytes = new Uint8Array(text.length >> 1);
  let count = 0;
  let unfinished = false;
  for (let at = 0; at < text.length; at++) {
    if (isSpace(text.charCodeAt(at))) continue;
    const high = digitAt(text, at);
    if (high < 0) return { problem: "Not hex" };
    const low = at + 1 < text.length ? digitAt(text, at + 1) : -1;
    if (low >= 0) {
      bytes[count++] = high * 16 + low;
      at++;
    } else unfinished = true;
  }
  return unfinished ? { problem: "Unfinished hex" } : { bytes: bytes.slice(0, count) };
}

/** The bytes `text` spells, or null when it isn't whole hex (`hexProblem`). */
export const hexToBytes = (text) => read(text).bytes ?? null;

/** Why `text` isn't whole hex, in a few words, or null. */
export const hexProblem = (text) => read(text).problem ?? null;

/** `bytes` as hex, `perRow` of them to a line. */
export function layHex(bytes, perRow) {
  const rows = [];
  for (let from = 0; from < bytes.length; from += perRow) {
    rows.push(Array.from(bytes.subarray(from, from + perRow), hexOf).join(" "));
  }
  return rows.join("\n");
}

/** Pasted text with its digits paired up, whatever its spacing; as it is when it isn't whole hex. */
export function tidyHex(text) {
  const digits = text.replace(/\s+/g, "");
  if (digits.length % 2 || /[^0-9a-f]/i.test(digits)) return text;
  return digits.replace(/..(?=.)/g, "$& ");
}

/**
 * The changes ({ from, to, insert }) that lay whole hex out as `layHex` does,
 * touching only the space between bytes; none while `text` isn't whole hex.
 */
export function layoutChanges(text, perRow) {
  const changes = [];
  let count = 0;
  let at = 0;
  while (at <= text.length) {
    const from = at;
    while (at < text.length && isSpace(text.charCodeAt(at))) at++;
    const wanted = !count || at === text.length ? "" : count % perRow ? " " : "\n";
    if (text.slice(from, at) !== wanted) changes.push({ from, to: at, insert: wanted });
    if (at === text.length) break;
    if (digitAt(text, at) < 0 || at + 1 >= text.length || digitAt(text, at + 1) < 0) return [];
    at += 2;
    count++;
  }
  return changes;
}

/** `byte` as the character beside its hex, a dot when it has none. */
export const readableByte = (byte) => (byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : "·");

/** `bytes` as text beside their hex, one character each. */
export const readable = (bytes) => Array.from(bytes, readableByte).join("");
