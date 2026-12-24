// Text around or inside a body that says where something starts or ends: a
// chunk's size, a multipart boundary, a length, another message. Whitespace
// added to such a body breaks it, whatever format it is in. No imports, so
// the worker and httpHighlight.js can both use it.

const TRANSFER_ENCODING = /transfer[-_ ]?encoding/i;
const CHUNK_SIZE = /^\s*(?:0x)?[\da-f]+[ \t]*(?:;[^\r\n]*)?[\r\n]/i;
const LAST_CHUNK = /[\r\n]0+[ \t]*(?:;[^\r\n]*)?(?:\r\n|\n)(?:[^\r\n]+(?:\r\n|\n))*(?:\r\n|\n)$/;
const LAST_CHUNK_ROOM = 4096;

/**
 * Whether `body` is still in the chunks of a chunked message whose head is
 * `head`: it starts with a chunk's size or ends with the last, empty chunk.
 * Most captured bodies are decoded and keep the header. A decoded body can
 * start as a size does (`a` alone on the first line of a style sheet), and
 * counts as chunked too, since a size may be wrong on purpose.
 */
export const inChunks = (head, body) =>
  TRANSFER_ENCODING.test(head) && (CHUNK_SIZE.test(body.slice(0, LAST_CHUNK_ROOM)) || LAST_CHUNK.test(body.slice(-LAST_CHUNK_ROOM)));

/** Like `inChunks`, without copying a multi-MB body out of `text`. */
export const inChunksAt = (text, from) => {
  if (!TRANSFER_ENCODING.test(text.slice(0, from))) return false;
  const bodyLen = text.length - from;
  if (CHUNK_SIZE.test(text.slice(from, from + LAST_CHUNK_ROOM))) return true;
  const tailStart = bodyLen > LAST_CHUNK_ROOM ? text.length - LAST_CHUNK_ROOM : from;
  return LAST_CHUNK.test(text.slice(tailStart));
};

// What starts a body that is more than its format: a length on a line of its
// own, in decimal or as a chunk's, a multipart boundary, and what keeps JSON from running as a script,
// which its reader cuts off by its length.
const FRAMED = /^\s*(?:(?=[a-f]*\d)[\da-f]+[ \t]*[\r\n]|--[^\s<>]+[ \t]*[\r\n]+[\w-]+:|\)\]\}|for\s*\(\s*;\s*;\s*\)|while\s*\(\s*(?:1|true)\s*\)|throw\s|\{\s*\}\s*&&)/i;
// The first line of an HTTP message, as in a smuggled request.
const MESSAGE = /HTTP\/\d(?:\.\d+)?(?: \d{3}\b|[ \t]*(?:[\r\n]|$))/;

/**
 * Whether `body` holds framing or another message, so that a text to send must
 * keep it as it is. JSON has its own, stricter check (`spaceMatters`).
 */
export const isFramed = (body) => FRAMED.test(body) || LAST_CHUNK.test(body.slice(-LAST_CHUNK_ROOM)) || MESSAGE.test(body);
