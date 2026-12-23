// Keeps an HTTP message's Content-Length right when Prettify or typing
// (lengthFollows.js) changes its body.

const encoder = new TextEncoder();
/** The length of `text` in bytes, as it will be sent. */
export const byteLength = (text) => encoder.encode(text).length;

const FIELD = /(?<=\n)(content-length:[ \t]*)(\d+)(?=[ \t]*\r?\n(?![ \t]))/i;
const nameIs = (line, name) => line.split(":", 1)[0].trim().toLowerCase() === name;

/**
 * The Content-Length `head` declares: { at, digits }, where its digits start
 * and what they are. Null for one that is repeated or malformed or beside
 * Transfer-Encoding, which may be there on purpose, and for none.
 */
export function declaredLength(head) {
  const match = FIELD.exec(head);
  if (!match) return null;
  const lines = head.split(/\r\n?|\n/).slice(1);
  if (lines.filter((line) => nameIs(line, "content-length")).length !== 1) return null;
  if (lines.some((line) => nameIs(line, "transfer-encoding"))) return null;
  return { at: match.index + match[1].length, digits: match[2] };
}

/**
 * `head` with its Content-Length set to the length of `body`, when it was
 * right for `before`, the body until now. Only its digits change. A wrong,
 * repeated or malformed one, or one beside Transfer-Encoding, may be there on
 * purpose and stays, and none is ever added.
 */
export const withContentLength = (head, before, body) => withLength(head, byteLength(before), byteLength(body));

/** The same for two lengths in bytes. */
export function withLength(head, before, length) {
  const declared = declaredLength(head);
  if (!declared || declared.digits !== String(before)) return head;
  return head.slice(0, declared.at) + length + head.slice(declared.at + declared.digits.length);
}
