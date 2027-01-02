// Shared UTF-8 byte-buffer helpers for Prettify's scanners and whitespace check.
// Operating on UTF-8 Uint8Arrays lets V8 and JSC scan and copy ASCII syntax
// bytes at memory bandwidth without allocating millions of substring objects.
// Because UTF-8 multi-byte sequences only use bytes >= 0x80, ASCII syntax bytes
// (< 0x80) never collide with non-ASCII characters.

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

/** Whether `text` contains an unpaired UTF-16 surrogate that TextEncoder would replace with U+FFFD. */
export function hasLoneSurrogate(text) {
  const len = text.length;
  for (let i = 0; i < len; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdfff) {
      if (c <= 0xdbff && i + 1 < len) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          i++;
          continue;
        }
      }
      return true;
    }
  }
  return false;
}

/**
 * Encodes `text` to UTF-8 bytes when the round-trip back through TextDecoder is
 * bit-exact (every valid UTF-16 string, including all non-ASCII and surrogate
 * pairs). Returns null only if `text` contains an unpaired surrogate, so the
 * caller can take its UTF-16 string path.
 */
export function encodeSafe(text) {
  const bytes = encoder.encode(text);
  // Every non-ASCII char encodes to >= 2 bytes, so equal length proves pure ASCII.
  if (bytes.length === text.length) return bytes;
  // TextEncoder only alters unpaired surrogates, turning them into U+FFFD (EF BF BD).
  if (bytes.indexOf(0xef) < 0) return bytes;
  return hasLoneSurrogate(text) ? null : bytes;
}

/** Decodes `bytes[0..length)` back to a UTF-16 string without stripping a leading BOM. */
export const decodeBytes = (bytes, length) => decoder.decode(bytes.subarray(0, length));

/** Grows a Uint8Array output buffer to hold at least `needed` bytes. */
export function growBuffer(buf, used, needed) {
  let cap = buf.length || 256;
  while (cap < needed) cap = cap < 16_777_216 ? cap * 2 : cap + 16_777_216;
  const next = new Uint8Array(cap);
  next.set(buf.subarray(0, used));
  return next;
}

/** Maximum indentation depth supported by the byte formatters. */
export const MAX_INDENT_BYTES = 100;
