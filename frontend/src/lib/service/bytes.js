// The control API sends Go []byte fields (traffic raw, launch raw) as
// standard base64. The app shows raw HTTP as text:
// UTF-8, with invalid bytes as U+FFFD.

const utf8Decoder = new TextDecoder();
const utf8Encoder = new TextEncoder();
const hasNativeFromBase64 = typeof Uint8Array.fromBase64 === "function";
const hasNativeToBase64 = typeof Uint8Array.prototype.toBase64 === "function";

/** Decodes UTF-8 bytes to a string; "" for null/empty. */
export function decodeUtf8(bytes) {
  if (!bytes || bytes.length === 0) return "";
  return utf8Decoder.decode(bytes);
}

/**
 * Trims a trailing incomplete UTF-8 multi-byte sequence (1–3 bytes) from a
 * byte prefix cut at an arbitrary byte boundary so previews never end in U+FFFD.
 * Complete UTF-8 sequences and genuine invalid bytes are left untouched.
 */
export function trimIncompleteUtf8(bytes) {
  if (!bytes || bytes.length === 0) return bytes;
  let i = bytes.length - 1;
  let continuations = 0;
  while (i >= 0 && (bytes[i] & 0xc0) === 0x80 && continuations < 3) {
    i--;
    continuations++;
  }
  if (i < 0) return bytes;
  const lead = bytes[i];
  let expected = 0;
  if (lead >= 0xc2 && lead <= 0xdf) expected = 2;
  else if (lead >= 0xe0 && lead <= 0xef) expected = 3;
  else if (lead >= 0xf0 && lead <= 0xf4) expected = 4;
  else return bytes;
  return bytes.length - i < expected ? bytes.subarray(0, i) : bytes;
}

/** Decodes a UTF-8 byte prefix cleanly without a trailing U+FFFD from a split rune. */
export function decodeUtf8Prefix(bytes) {
  if (!bytes || bytes.length === 0) return "";
  return utf8Decoder.decode(trimIncompleteUtf8(bytes));
}

/** Encodes a string to UTF-8 bytes. */
export function encodeUtf8(text) {
  return utf8Encoder.encode(text ?? "");
}

/** Base64 bytes as a Uint8Array; null for none. */
export function decodeBase64Bytes(base64) {
  if (!base64) return null;
  if (hasNativeFromBase64) return Uint8Array.fromBase64(base64);
  const bin = atob(base64);
  const len = bin.length;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Decodes at most the first `maxBytes` bytes of a standard base64 string
 * without decoding the remainder. Ideal for table/list previews of huge
 * binary or text payloads. Returns null for empty input.
 */
export function decodeBase64Prefix(base64, maxBytes) {
  if (!base64) return null;
  if (!(maxBytes > 0)) return new Uint8Array(0);
  // Every 4 base64 characters decode to 3 bytes.
  const charsNeeded = Math.ceil(maxBytes / 3) * 4;
  const slice = base64.length > charsNeeded ? base64.slice(0, charsNeeded) : base64;
  const bytes = decodeBase64Bytes(slice);
  return bytes && bytes.length > maxBytes ? bytes.subarray(0, maxBytes) : bytes;
}

/** Base64 bytes as UTF-8 text; "" for none. */
export function decodeBase64Text(base64) {
  const bytes = decodeBase64Bytes(base64);
  return bytes ? utf8Decoder.decode(bytes) : "";
}

/** Bytes as standard base64. */
export function encodeBase64Bytes(bytes) {
  if (!bytes || bytes.length === 0) return "";
  if (hasNativeToBase64) return bytes.toBase64();
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Text as the base64 of its UTF-8 bytes. */
export function encodeBase64Text(text) {
  return encodeBase64Bytes(utf8Encoder.encode(text ?? ""));
}
