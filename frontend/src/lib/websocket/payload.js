// Pure WebSocket payload helpers: lossless editable-vs-hex detection for held
// messages and exact byte encoding for WebSocket Inject (Text, Hex, Close).
import {
  decodeBase64Bytes,
  decodeBase64Prefix,
  decodeUtf8,
  decodeUtf8Prefix,
  encodeBase64Bytes,
  encodeUtf8,
} from "../service/bytes.js";

/** Decodes a WebSocket message payload (base64 string, Uint8Array, or byte array) to Uint8Array. */
export function payloadBytes(payload) {
  if (!payload) return new Uint8Array(0);
  if (payload instanceof Uint8Array) return payload;
  if (Array.isArray(payload)) return Uint8Array.from(payload);
  if (typeof payload === "string") return decodeBase64Bytes(payload);
  return encodeUtf8(String(payload));
}

/** Formats bytes as space-separated lowercase hex pairs ("de ad be ef"). */
export function hexOf(bytes) {
  if (!bytes || bytes.length === 0) return "";
  const parts = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) parts[i] = bytes[i].toString(16).padStart(2, "0");
  return parts.join(" ");
}

/**
 * Decodes a held WebSocket payload for Checkpoint editing: returns UTF-8 text
 * with `editable: true` when the bytes decode losslessly as UTF-8, otherwise
 * returns read-only hex (`editable: false`) so editing never corrupts binary
 * bytes into U+FFFD (EF BF BD).
 */
export function editableWsPayload(payload) {
  if (!payload) return { text: "", editable: true };
  let bytes;
  try {
    bytes = payloadBytes(payload);
  } catch {
    return { text: String(payload), editable: true };
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { text, editable: true };
  } catch {
    return { text: hexOf(bytes), editable: false };
  }
}

/** Parses whitespace-separated or contiguous hex pairs into a Uint8Array. */
export function parseHexBytes(text) {
  const cleaned = String(text ?? "").replace(/\s+/g, "");
  if (!cleaned) return new Uint8Array(0);
  if (cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(cleaned)) {
    throw new Error("Hex payload must contain an even number of hexadecimal digits");
  }
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Encodes a WebSocket Close frame payload (`""`, `"close"`, `"close 1000"`,
 * `"close 1000: bye"`, `"1000"`, or `"1000 bye"`) into RFC 6455 wire bytes:
 * 2-byte big-endian close code followed by UTF-8 reason bytes.
 */
export function encodeClosePayload(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed || /^close$/i.test(trimmed)) return new Uint8Array(0);
  const match = /^(?:close\s+)?(\d{1,5})(?:\s*:\s*|\s+(.*)|$)(.*)$/i.exec(trimmed);
  if (!match) {
    throw new Error('Close payload must start with a status code, e.g. "close 1000: reason"');
  }
  const code = Number(match[1]);
  if (!Number.isInteger(code) || code < 0 || code > 65535) {
    throw new Error("Close status code must be between 0 and 65535");
  }
  const reasonText = match[2] !== undefined ? match[2] : (match[3] ?? "");
  const reason = reasonText ? encodeUtf8(reasonText) : new Uint8Array(0);
  const out = new Uint8Array(2 + reason.length);
  out[0] = (code >> 8) & 0xff;
  out[1] = code & 0xff;
  out.set(reason, 2);
  return out;
}

/**
 * Base64-encodes a WebSocket Inject payload for `POST /websocket/{id}/inject`.
 * Uses raw hex parsing when `encoding === "hex"`, RFC 6455 close-frame encoding
 * for opcode 8 (Close), and UTF-8 bytes otherwise.
 */
export function encodeInjectPayload(opcode, payload, { encoding = "text" } = {}) {
  if (encoding === "hex") return encodeBase64Bytes(parseHexBytes(payload));
  if (Number(opcode) === 8) return encodeBase64Bytes(encodeClosePayload(payload));
  return encodeBase64Bytes(encodeUtf8(String(payload ?? "")));
}

/**
 * Formats a WebSocket message payload for table previews (`preview: true`) or
 * the detail/inject editor (`preview: false`). Truncated UTF-8 prefixes trim
 * any trailing split multi-byte rune so previews never end in U+FFFD.
 */
export function formatWebSocketPayload(msg, preview = false) {
  if (!msg?.Payload) return "";
  let truncatedByPrefix = false;
  let bytes;
  if (preview) {
    // Decode only the prefix needed for the table preview instead of
    // decoding multi-megabyte base64 frames on every render.
    const maxBytes = msg.Opcode === 2 || msg.IsBinary ? 33 : 320;
    const charsNeeded = Math.ceil(maxBytes / 3) * 4;
    truncatedByPrefix = msg.Payload.length > charsNeeded;
    bytes = decodeBase64Prefix(msg.Payload, maxBytes);
  } else {
    bytes = decodeBase64Bytes(msg.Payload);
  }
  if (!bytes) return "";
  const truncated = truncatedByPrefix || Boolean(msg.PayloadTruncated);

  if (msg.Opcode === 8) {
    if (bytes.length < 2) return "close";
    const code = (bytes[0] << 8) | bytes[1];
    const reason = truncated ? decodeUtf8Prefix(bytes.subarray(2)) : decodeUtf8(bytes.subarray(2));
    return reason ? `close ${code}: ${reason}` : `close ${code}`;
  }
  if (msg.Opcode === 2 || msg.IsBinary) {
    const hasMore = truncated || bytes.length > 32;
    const slice = preview && bytes.length > 32 ? bytes.subarray(0, 32) : bytes;
    const hex = hexOf(slice);
    return preview && hasMore ? `${hex} …` : hex;
  }
  const text = truncated ? decodeUtf8Prefix(bytes) : decodeUtf8(bytes);
  if (preview && (truncated || text.length > 80)) return text.slice(0, 80) + "…";
  return text;
}
