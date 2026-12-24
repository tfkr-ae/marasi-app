// How a Launchpad draft is sent while Advanced is on: its send settings,
// reading what was typed into them, and the body of
// POST /launchpad/{id}/launch. Pure, so the store and the controls share it.
//
// A draft holds its settings in `send`, absent until one is set:
//   target  host:port as typed; "" follows the request's Host
//   sni     as typed; "" leaves it to Marasi
// TLS isn't one of them: it is the draft's HTTPS choice.
import { encodeBase64Text } from "../service/bytes.js";

/** The settings of a draft that has none of its own. */
export const DEFAULT_SEND = Object.freeze({ target: "", sni: "" });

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
  const end = text.search(/\r?\n\r?\n/);
  const head = end < 0 ? text : text.slice(0, end);
  return /^(?:host|:authority):[ \t]*(\S+)/im.exec(head)?.[1] ?? "";
}

// The settings that count, trimmed: SNI only goes out over TLS.
const settingsOf = (send, useHttps) => ({
  target: (send?.target ?? "").trim(),
  sni: useHttps ? (send?.sni ?? "").trim() : "",
});

/**
 * Why a draft { raw, useHttps, send } can't be launched as its settings
 * say, as { field, text } for the field to fix, or null.
 */
export function sendProblem({ raw, useHttps, send }) {
  const { target, sni } = settingsOf(send, useHttps);
  if (target && !parseTarget(target)) return { field: "target", text: "Not a host:port" };
  if (UNSAFE.test(sni)) return { field: "sni", text: "Not a server name" };
  if (sni && !target && !parseTarget(hostOf(raw))) return { field: "target", text: "No Host to follow" };
  return null;
}

/**
 * The launch body of a draft { raw, rawBase64, useHttps, send }. `rawBase64`,
 * when given, is the request's own bytes, sent in place of the text. With
 * `send` null (Advanced off) or at its defaults, it names only the scheme.
 * Check `sendProblem` first.
 */
export function launchBody({ raw, rawBase64, useHttps, send = null }) {
  const body = { raw: rawBase64 || encodeBase64Text(raw) };
  const { target, sni } = settingsOf(send, useHttps);
  if (!target && !sni) return { ...body, scheme: useHttps ? "https" : "http" };
  const { host, port } = parseTarget(target || hostOf(raw));
  body.target = { host, tls: Boolean(useHttps) };
  if (port !== null) body.target.port = port;
  if (sni) body.target.sni = sni;
  return body;
}
