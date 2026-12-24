// How a launchpad entry was sent, read from its details: what Marasi
// recorded in the pair's metadata (`raw`, `target`, `connection_id`,
// `negotiated_alpn`), and
// for a plain entry, which has none of these, its scheme and Host.
import { targetText } from "./sending.js";

const TLS_BY_SCHEME = { http: false, https: true, ws: false, wss: true };

/**
 * How the entry of `details` was sent, null until its request is read:
 *   plain    nothing recorded: HTTP, to its Host
 *   raw      a raw launch
 *   target   { host, port, tls, sni, alpn } as recorded, or null
 *   connectionId  the launch connection that carried it, or null
 *   tls      over TLS or not, null when it doesn't say
 *   host     the request's Host
 *   chose    the protocol the origin chose from the ALPN list, "" for none,
 *            null when that isn't recorded
 *   notHTTP  its reply isn't HTTP
 */
export function sentHow(details) {
  const { Request, Response, Metadata } = details ?? {};
  if (Request?.Raw === undefined) return null;
  const raw = Boolean(Metadata?.raw);
  const target = Metadata?.target ?? null;
  return {
    plain: !raw && !target,
    raw,
    target,
    connectionId: Metadata?.connection_id ?? null,
    tls: target ? Boolean(target.tls) : (TLS_BY_SCHEME[Request.Scheme] ?? null),
    host: Request.Host ?? "",
    chose: Metadata?.negotiated_alpn ?? null,
    notHTTP: raw && Boolean(Response) && !Response.StatusCode,
  };
}

const alpnText = (list) => list.join(",") || "none";

/** `how` as a draft's { useHttps, send }, as they would be typed. `useHttps` is null when it doesn't say. */
export const settingsOfSent = ({ raw, target, tls }) => ({
  useHttps: tls,
  send: {
    raw,
    target: target ? targetText(target) : "",
    sni: target?.sni ?? "",
    alpn: target?.alpn ? alpnText(target.alpn) : "",
  },
});

function alpnPart({ target, chose }) {
  if (!target?.alpn) return "";
  const offered = `ALPN ${alpnText(target.alpn)}`;
  return target.alpn.length && chose !== null ? `${offered} → ${chose || "none"}` : offered;
}

/**
 * `how` in a line: "Raw · 10.0.0.5:9443 · TLS · SNI front.test · ALPN h2 → h2 ·
 * over 10.0.0.5:9443". `connection` is the connection that carried it, null
 * when it isn't listed, as only a closed one can be.
 */
export const howText = (how, connection = null) =>
  [
    how.raw ? "Raw" : "HTTP",
    how.target ? targetText(how.target) : how.host,
    how.tls && "TLS",
    how.target?.sni && `SNI ${how.target.sni}`,
    alpnPart(how),
    how.connectionId && `over ${connection?.Name ?? "a closed connection"}`,
    how.notHTTP && "reply isn't HTTP",
  ]
    .filter(Boolean)
    .join(" · ");
