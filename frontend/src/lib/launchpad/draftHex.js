// A Launchpad draft's `hex` while its Hex view is open: the bytes a launch
// sends, in place of the draft's text.
//   base64  the bytes, null while what is typed isn't whole hex
//   typed   what is typed then, else "": the pane lays the bytes out itself
//   isText  whether the draft's text can hold the bytes
// The draft's `raw` is meanwhile the last text that held them, so the text
// editor never gets, or undoes to, a text that stands for other bytes.
import { decodeBase64Text, encodeBase64Bytes, encodeBase64Text } from "../service/bytes.js";
import { hexProblem, hexToBytes } from "./hex.js";

/** Why bytes that aren't text stay in Hex. */
export const NOT_TEXT = "Not text, so only Hex";

/**
 * Whether text can hold the bytes: decoding and encoding them gives the same
 * ones. It loses a byte that isn't UTF-8 and a leading byte order mark, but
 * not a U+FFFD that was sent.
 */
export const isText = (base64) => encodeBase64Text(decodeBase64Text(base64)) === base64;

/** The `hex` of a draft of these bytes. */
export const hexOfBytes = (base64) => ({ base64, typed: "", isText: isText(base64) });

/** The `hex` of a draft whose Hex pane holds `text`. */
export function hexOfTyped(text) {
  const bytes = hexToBytes(text);
  return bytes ? hexOfBytes(encodeBase64Bytes(bytes)) : { base64: null, typed: text, isText: false };
}

/** Why the draft can't be read as text, or null: it can, or isn't in Hex. */
export function hexKeeps(hex) {
  if (!hex || hex.isText) return null;
  return hex.base64 === null ? hexProblem(hex.typed) : NOT_TEXT;
}
