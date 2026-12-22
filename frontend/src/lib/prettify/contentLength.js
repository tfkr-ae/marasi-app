// Keeps an HTTP message's Content-Length right when Prettify changes its body.

const encoder = new TextEncoder();
/** The length of `text` in bytes, as it will be sent. */
const byteLength = (text) => encoder.encode(text).length;

const FIELD = /(?<=\n)(content-length:[ \t]*)(\d+)(?=[ \t]*\r?\n(?![ \t]))/i;
const nameIs = (line, name) => line.split(":", 1)[0].trim().toLowerCase() === name;

/**
 * `head` with its Content-Length set to the length of `body`, when it was
 * right for `before`, the body until now. Only its digits change. A wrong,
 * repeated or malformed one, or one beside Transfer-Encoding, may be there on
 * purpose and stays, and none is ever added.
 */
export function withContentLength(head, before, body) {
  const match = FIELD.exec(head);
  if (!match) return head;
  const lines = head.split(/\r\n?|\n/).slice(1);
  if (lines.filter((line) => nameIs(line, "content-length")).length !== 1) return head;
  if (lines.some((line) => nameIs(line, "transfer-encoding"))) return head;
  if (match[2] !== String(byteLength(before))) return head;
  const at = match.index + match[1].length;
  return head.slice(0, at) + byteLength(body) + head.slice(at + match[2].length);
}
