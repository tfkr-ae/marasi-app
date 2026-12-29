// Checks what an interface passes to an operation. Its code isn't trusted, so
// nothing goes into an address or a request unchecked. Each check returns the
// value to send, or refuses with what is wrong, naming it as `what`.
import { refuse } from "./refusal.js";

const wrong = (message) => refuse("invalid_argument", message);

/** Whether `value` is what Lua has as nil. */
export const isNil = (value) => value === undefined || value === null;

export function string(value, what) {
  if (typeof value !== "string") throw wrong(`${what} must be a text`);
  return value;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** An id, which is safe in a path. */
export function id(value, what) {
  if (typeof value !== "string" || !UUID.test(value)) throw wrong(`${what} must be an id`);
  return value.toLowerCase();
}

export const whole = (min, max) => (value, what) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw wrong(`${what} must be a whole number from ${min} to ${max}`);
  return value;
};

export function integer(value, what) {
  if (!Number.isSafeInteger(value)) throw wrong(`${what} must be a whole number`);
  return value;
}

export function number(value, what) {
  if (!Number.isFinite(value)) throw wrong(`${what} must be a number`);
  return value;
}

export function boolean(value, what) {
  if (typeof value !== "boolean") throw wrong(`${what} must be true or false`);
  return value;
}

export const oneOf = (...values) => (value, what) => {
  if (!values.includes(value)) throw wrong(`${what} must be ${values.map((v) => `"${v}"`).join(" or ")}`);
  return value;
};

/** An array, each item checked with `check`. */
export const listOf = (check) => (value, what) => {
  if (!Array.isArray(value)) throw wrong(`${what} must be an array`);
  return Array.from(value, (item) => check(item, `each of ${what}`));
};

const isPlain = (value) => typeof value === "object" && value !== null && [Object.prototype, null].includes(Object.getPrototypeOf(value));

function isJSON(value) {
  if (Array.isArray(value)) return Array.from(value).every(isJSON);
  if (isPlain(value)) return Object.values(value).every((v) => v === undefined || isJSON(v));
  return value === null || ["string", "boolean"].includes(typeof value) || Number.isFinite(value);
}

/** What JSON holds unchanged: no bytes, dates, maps or loops. */
export function json(value, what) {
  let fits = false;
  try {
    fits = isJSON(value);
  } catch {
    // A loop never ends, until there is no room for it.
  }
  if (!fits) throw wrong(`${what} must hold only what JSON can`);
  return value;
}

export function object(value, what) {
  if (!isPlain(value)) throw wrong(`${what} must be an object`);
  return value;
}

/** Bytes as a Uint8Array; a text gives its UTF-8. */
export function bytes(value, what) {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw wrong(`${what} must be a Uint8Array or a text`);
}

/** A mime type, which goes in a header. */
export function mimeType(value, what) {
  if (!/^[ -~]*$/.test(string(value, what))) throw wrong(`${what} must be plain text`);
  return value;
}

/** The fields of a file to attach, for `fields`. */
export const FILE = { filename: filled, mime_type: mimeType, data: bytes };

/** A Document's revision, `3`, `"3"` or `"\"3\""`, as an If-Match header has it. */
export function revision(value, what) {
  const [, digits] = /^"?([1-9]\d*)"?$/.exec(typeof value === "number" ? String(value) : string(value, what)) ?? [];
  if (!digits) throw wrong(`${what} must be a revision`);
  return `"${digits}"`;
}

/**
 * The fields of an object, each checked by its own of `checks`. One that is
 * null or undefined is left out, as nil is in a Lua table, unless its check
 * `takesNull`. An unknown one is refused, and so is a missing one of `required`.
 */
export function fields(value, checks, { what = "options", required = [] } = {}) {
  const given = {};
  for (const [key, item] of Object.entries(isNil(value) ? {} : object(value, what))) {
    if (!Object.hasOwn(checks, key)) throw wrong(`unknown field ${key}, not one of: ${Object.keys(checks).join(", ")}`);
    if (!isNil(item) || (item === null && checks[key].takesNull)) given[key] = checks[key](item, key);
  }
  for (const key of required) if (!(key in given)) throw wrong(`${key} is required`);
  return given;
}

/** A text that must not be empty. */
export function filled(value, what) {
  if (!string(value, what)) throw wrong(`${what} is required`);
  return value;
}
