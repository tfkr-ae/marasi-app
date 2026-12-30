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
//   connectionId  the launch connection to use, which has a target, TLS, SNI
//           and ALPN of its own; null opens a new one for each launch
// TLS isn't one of them: it is the draft's HTTPS choice.
import { encodeBase64Text } from "../service/bytes.js";

/** The settings of a draft that has none of its own. */
export const DEFAULT_SEND = Object.freeze({ target: "", sni: "", raw: false, alpn: "", wait: "", connectionId: null });

const URL_SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i;
const TLS_BY_SCHEME = { http: false, https: true, ws: false, wss: true };
/** Whether a URL scheme goes over TLS; undefined for one a launch can't have. */
export const tlsOf = (scheme) => TLS_BY_SCHEME[scheme];
// Marasi refuses spaces and control characters in a host or a server name.
const UNSAFE = /[\x00-\x20\x7f]/;

export function isIPv6(host) {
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
    tls = tlsOf(scheme[1].toLowerCase());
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

/** Whether Marasi reads `raw` as an HTTP/2 request: its first line ends in " HTTP/2" (marasi rawhttp.IsHTTP2Text). */
export const isHTTP2 = (raw) => / HTTP\/2\r?$/.test((raw ?? "").split("\n", 1)[0]);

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

// The launch target of a draft { raw, useHttps, send }, null when it names no host.
function targetOf({ raw, useHttps, send }) {
  const { target, sni, alpn } = settingsOf(send, useHttps);
  const at = parseTarget(target || hostOf(raw));
  if (!at) return null;
  return {
    host: at.host,
    tls: Boolean(useHttps),
    ...(at.port !== null && { port: at.port }),
    ...(sni && { sni }),
    ...(alpn && { alpn }),
  };
}

/** A target's address with its port, which TLS decides when it names none: "a.test:443". */
export const addressText = ({ host, port, tls }) => targetText({ host, port: port ?? (tls ? 443 : 80) });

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

// The path a request's first line names, without its query, "/" for none. A
// raw launch can hold anything, so what a URL can't is escaped.
function pathOf(raw) {
  const target = /^\S+[ \t]+(\S+)/.exec((raw ?? "").split("\n", 1)[0])?.[1] ?? "";
  const path = (/^[a-z][a-z0-9+.-]*:\/\/[^/?]*(.*)$/i.exec(target)?.[1] ?? target).split("?")[0];
  if (!path.startsWith("/")) return "/";
  return path.replace(/%(?![0-9a-f]{2})/gi, "%25").replace(/#/g, "%23").replace(/[\x00-\x1f\x7f]/g, encodeURIComponent);
}

/**
 * The URL a draft { raw, useHttps, send } launches to, for a scope check:
 * where it connects, whatever its Host says, and the path without the query,
 * which scope never matches. `connection`, a launch connection, takes the
 * place of the target. Null when it names no host.
 */
export function launchURL({ raw, useHttps, send = null, connection = null }) {
  const at = connection ? { host: connection.Host, port: connection.Port, tls: connection.TLS } : targetOf({ raw, useHttps, send });
  return at ? `${at.tls ? "https" : "http"}://${targetText({ host: at.host, port: at.port ?? null })}${pathOf(raw)}` : null;
}

/** Why no connection can be opened to where a draft would go, as `sendProblem`, or null. */
export const connectProblem = (draft) => sendProblem(draft) ?? (targetOf(draft) ? null : { field: "target", text: "No Host to follow" });

/**
 * The body that opens a connection to where a draft would go: HTTP/2 for an
 * HTTP/2 request sent as HTTP, and otherwise a plain socket, which carries
 * HTTP/1.1 and raw launches. Check `connectProblem` first.
 */
export function connectBody(draft) {
  const target = targetOf(draft);
  return { ...target, ...(!draft.send?.raw && isHTTP2(draft.raw) && { protocol: "h2" }) };
}

// Where a draft's settings connect to, whether it names the target or follows
// the Host. A connection has all of that itself.
function wayOf({ raw, useHttps, send }) {
  const { target, sni, raw: exact, alpn } = settingsOf(send, useHttps);
  if (send?.connectionId) return JSON.stringify([exact, send.connectionId]);
  const at = parseTarget(target || hostOf(raw));
  const address = at ? addressText({ ...at, tls: useHttps }).toLowerCase() : target;
  return JSON.stringify([exact, Boolean(useHttps), address, sni, alpn]);
}

/** Whether two drafts { raw, useHttps, send } go out the same way: HTTP or raw, over one connection, or to one address, SNI and ALPN. The read time doesn't count. */
export const sendsAlike = (a, b) => wayOf(a) === wayOf(b);

/**
 * The launch body of a draft { raw, rawBase64, useHttps, send }. `rawBase64`,
 * when given, is the request's own bytes, sent in place of the text. With
 * `send` null (Advanced off) or at its defaults, it names only the scheme.
 * A connection takes the place of both. Check `sendProblem` first.
 */
export function launchBody({ raw, rawBase64, useHttps, send = null }) {
  const body = { raw: rawBase64 || encodeBase64Text(raw) };
  const { target, sni, raw: exact, wait } = settingsOf(send, useHttps);
  if (exact) body.mode = "raw";
  if (wait !== "") body.read_timeout_ms = Number(wait);
  if (send?.connectionId) return { ...body, connection_id: send.connectionId };
  if (!target && !sni && !exact) return { ...body, scheme: useHttps ? "https" : "http" };
  return { ...body, target: targetOf({ raw, useHttps, send }) };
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
