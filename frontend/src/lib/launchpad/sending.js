// How a Launchpad draft is sent while Advanced is on: its send settings,
// reading what was typed into them, and the body of
// POST /launchpad/{id}/launch. Pure, so the store and the controls share it.
//
// A draft holds its settings in `send`, absent until one is set:
//   target  host:port as typed; "" follows the request's Host
//   sni     as typed; "" leaves it to Marasi
//   raw     a raw launch: the exact bytes, straight to the target
//   alpn    raw over TLS: the list to offer as typed; "" is Marasi's own
//           offer, "none" offers no ALPN
//   wait    raw: ms to read the reply for; "" until it settles, "0" only writes
// TLS isn't one of them: it is the draft's HTTPS choice.
import { encodeBase64Text } from "../service/bytes.js";

/** The settings of a draft that has none of its own. */
export const DEFAULT_SEND = Object.freeze({ target: "", sni: "", raw: false, alpn: "", wait: "" });

const URL_SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i;
const TLS_BY_SCHEME = { http: false, https: true, ws: false, wss: true };
// Marasi refuses spaces and control characters in a host or a server name.
const UNSAFE = /[\x00-\x20\x7f]/;

function isIPv6(host) {
  if (!host.includes(":") || !/^[0-9a-f:.]+$/i.test(host)) return false;
  try {
    new URL(`http://[${host}]/`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads "host", "host:port", "[::1]:443", "::1" or a URL as
 * { host, port, tls }: an IPv6 host without its brackets, and `port` and
 * `tls` null when the text doesn't say. Null when it is none of them.
 */
export function parseTarget(text) {
  let rest = (text ?? "").trim();
  let tls = null;
  const scheme = URL_SCHEME.exec(rest);
  if (scheme) {
    tls = TLS_BY_SCHEME[scheme[1].toLowerCase()];
    if (tls === undefined) return null;
    const authority = rest.slice(scheme[0].length).split(/[/?#]/)[0];
    rest = authority.slice(authority.lastIndexOf("@") + 1);
  }
  if (isIPv6(rest)) return { host: rest, port: null, tls };
  const match = /^(?:\[([^\]]+)\]|([^:/\\[\]?#@]+))(?::(\d{1,5}))?$/.exec(rest);
  if (!match || UNSAFE.test(rest)) return null;
  const [, bracketed, name, digits] = match;
  if (bracketed && !isIPv6(bracketed)) return null;
  const port = digits ? Number(digits) : null;
  if (port !== null && (port < 1 || port > 65535)) return null;
  return { host: bracketed ?? name, port, tls };
}

/** A parsed target as the field shows it: "a.test:443", "[::1]:443". */
export function targetText({ host, port }) {
  const shown = host.includes(":") ? `[${host}]` : host;
  return port === null ? shown : `${shown}:${port}`;
}

/** The Host or :authority the request names, "" for none. */
export function hostOf(raw) {
  const text = raw ?? "";
  const end = text.search(/(?:\r\n|\n|\r(?!\n)){2}/);
  const head = end < 0 ? text : text.slice(0, end);
  return /^(?:host|:authority):[ \t]*(\S+)/im.exec(head)?.[1] ?? "";
}

/** A read time as typed, in whole ms: its digits, up to 7 of them. */
export const readTime = (text) => (text ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 7);

// The ALPN list as typed: null for Marasi's own offer, [] for none.
function alpnList(text) {
  const names = (text ?? "").split(/[\s,]+/).filter(Boolean);
  if (!names.length) return null;
  return names.length === 1 && names[0] === "none" ? [] : names;
}
// What Marasi takes as a protocol name: printable ASCII, up to 255 bytes.
const ALPN_NAME = /^[\x21-\x7e]{1,255}$/;

// The settings that count, trimmed: SNI only goes out over TLS, ALPN with a
// raw launch over TLS, and a read time with a raw launch.
const settingsOf = (send, useHttps) => ({
  target: (send?.target ?? "").trim(),
  sni: useHttps ? (send?.sni ?? "").trim() : "",
  raw: Boolean(send?.raw),
  alpn: send?.raw && useHttps ? alpnList(send.alpn) : null,
  wait: send?.raw ? (send.wait ?? "") : "",
});

/**
 * Why a draft { raw, useHttps, send } can't be launched as its settings
 * say, as { field, text } for the field to fix, or null.
 */
export function sendProblem({ raw, useHttps, send }) {
  const { target, sni, raw: exact, alpn } = settingsOf(send, useHttps);
  if (target && !parseTarget(target)) return { field: "target", text: "Not a host:port" };
  if (UNSAFE.test(sni)) return { field: "sni", text: "Not a server name" };
  if (alpn && !alpn.every((name) => ALPN_NAME.test(name))) return { field: "alpn", text: "Not a protocol list" };
  if ((sni || exact) && !target && !parseTarget(hostOf(raw))) return { field: "target", text: "No Host to follow" };
  return null;
}

// Where a draft's settings connect to, whether it names the target or follows the Host.
function wayOf({ raw, useHttps, send }) {
  const { target, sni, raw: exact, alpn } = settingsOf(send, useHttps);
  const at = parseTarget(target || hostOf(raw));
  const address = at ? targetText({ host: at.host.toLowerCase(), port: at.port ?? (useHttps ? 443 : 80) }) : target;
  return JSON.stringify([exact, Boolean(useHttps), address, sni, alpn]);
}

/** Whether two drafts { raw, useHttps, send } go out the same way: HTTP or raw, to one address, SNI and ALPN. The read time doesn't count. */
export const sendsAlike = (a, b) => wayOf(a) === wayOf(b);

/**
 * The launch body of a draft { raw, rawBase64, useHttps, send }. `rawBase64`,
 * when given, is the request's own bytes, sent in place of the text. With
 * `send` null (Advanced off) or at its defaults, it names only the scheme.
 * Check `sendProblem` first.
 */
export function launchBody({ raw, rawBase64, useHttps, send = null }) {
  const body = { raw: rawBase64 || encodeBase64Text(raw) };
  const { target, sni, raw: exact, alpn, wait } = settingsOf(send, useHttps);
  if (exact) body.mode = "raw";
  if (wait !== "") body.read_timeout_ms = Number(wait);
  if (!target && !sni && !exact) return { ...body, scheme: useHttps ? "https" : "http" };
  const { host, port } = parseTarget(target || hostOf(raw));
  body.target = { host, tls: Boolean(useHttps) };
  if (port !== null) body.target.port = port;
  if (sni) body.target.sni = sni;
  if (alpn) body.target.alpn = alpn;
  return body;
}

// Where the body of an HTTP message starts, -1 when its head has no end. A
// lone CR ends no line, as no HTTP parser takes it for one.
function bodyStart(bytes) {
  for (let lf = bytes.indexOf(0x0a); lf >= 0; lf = bytes.indexOf(0x0a, lf + 1)) {
    const next = bytes[lf + 1] === 0x0d ? lf + 2 : lf + 1;
    if (bytes[next] === 0x0a) return next + 1;
  }
  return -1;
}

/**
 * The Content-Length that doesn't match the body of the message `bytes`, as
 * { declared, actual }, or null when every one does or there is none. A raw
 * launch sends it as written.
 */
export function lengthGap(bytes) {
  const start = bodyStart(bytes);
  if (start < 0) return null;
  const actual = bytes.length - start;
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, start));
  for (const [, declared] of head.matchAll(/^content-length[ \t]*:[ \t]*(\d+)[ \t]*$/gim)) {
    if (Number(declared) !== actual) return { declared, actual };
  }
  return null;
}
