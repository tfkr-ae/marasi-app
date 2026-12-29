// The line between the app's page and an interface's view (views.js). A view
// is a web view of its own, which takes and gives only texts, and its native
// side may deliver two of them in the wrong order. So each text is
// `<key> <number> <JSON>`. The key is a random one for each opening that only
// the app and its own page in the view know (relay.js): the extension's frame
// in there could reach the way out, but not say anything that counts.
//
// What an interface sends is structured clone's, which JSON isn't. Bytes, what
// is undefined and odd numbers go through. Anything else is an `Unsendable`,
// which every check in arguments.js refuses.
import { decodeBase64Bytes, encodeBase64Bytes } from "../../service/bytes.js";

/** Stands for a value that can't be sent, such as a Map. */
export class Unsendable {}

const DEPTH = 500;
const TAG = "$marasi";
const tagged = (kind, value) => ({ [TAG]: kind, value });
const isPlain = (value) => [Object.prototype, null].includes(Object.getPrototypeOf(value));

function pack(value, depth = 0) {
  if (depth > DEPTH) return tagged("unsendable");
  if (value === undefined) return tagged("undefined");
  if (typeof value === "number" && !Number.isFinite(value)) return tagged("number", String(value));
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) return value;
  if (typeof value !== "object") return tagged("unsendable");
  if (Array.isArray(value)) return Array.from(value, (item) => pack(item, depth + 1));
  if (value instanceof ArrayBuffer) return tagged("bytes", encodeBase64Bytes(new Uint8Array(value)));
  if (ArrayBuffer.isView(value)) return tagged("bytes", encodeBase64Bytes(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)));
  if (!isPlain(value)) return tagged("unsendable");
  const entries = Object.entries(value).map(([name, item]) => [name, pack(item, depth + 1)]);
  // Data that looks like a tag stays data.
  return Object.hasOwn(value, TAG) ? tagged("entries", entries) : Object.fromEntries(entries);
}

function unpack(value) {
  if (Array.isArray(value)) return value.map(unpack);
  if (typeof value !== "object" || value === null) return value;
  if (!Object.hasOwn(value, TAG)) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, unpack(item)]));
  switch (value[TAG]) {
    case "undefined":
      return undefined;
    case "number":
      return Number(value.value);
    case "bytes":
      return decodeBase64Bytes(value.value) ?? new Uint8Array();
    case "entries":
      return Object.fromEntries(value.value.map(([name, item]) => [name, unpack(item)]));
    default:
      return new Unsendable();
  }
}

/** One end. `send(text)` gives a text to the other, and `receive(message)` gets what that one said, in order. Returns `{say(message), hear(text)}`. */
export function createWire(key, { send, receive }) {
  let said = 0;
  let heard = 0;
  const early = new Map();
  return {
    say: (message) => send(`${key} ${++said} ${JSON.stringify(pack(message))}`),
    hear(text) {
      const [, given, number, body] = /^(\S+) (\d+) ([^]*)$/.exec(typeof text === "string" ? text : "") ?? [];
      if (given !== key) return;
      early.set(Number(number), body);
      while (early.has(heard + 1)) {
        const next = early.get(++heard);
        early.delete(heard);
        receive(unpack(JSON.parse(next)));
      }
    },
  };
}
