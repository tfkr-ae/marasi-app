// Launch connections: one socket to an origin that carries launches from any
// launchpad (GLOSSARY.md). Names, words and what one can carry. Pure: the
// store keeps the list, and the connection's shape is launchpadApi.js's
// toConnection.
import { isHTTP2, targetText } from "./sending.js";

/** Where a connection goes: "a.test:443", "[::1]:443". */
export const addressOf = ({ Host, Port }) => targetText({ host: Host, port: Port });

/** A connection's address where its name says something else than that, numbered or not, or "". */
export function unnamedAddress({ Name, ...connection }) {
  const address = addressOf(connection);
  const named = Name.startsWith(address) && /^(#\d+)?$/.test(Name.slice(address.length));
  return named ? "" : address;
}

/** `name`, with #2, #3 and so on while another of `connections` has it. */
export function freeName(name, connections) {
  const taken = new Set(connections.map((connection) => connection.Name));
  let free = name;
  for (let n = 2; taken.has(free); n++) free = `${name}#${n}`;
  return free;
}

export const isOpen = (connection) => connection?.State === "open";

const CLOSED = {
  user: "Disconnected",
  origin_closed: "Closed by the origin",
  route_swapped: "Closed: upstream proxy changed",
  cancelled: "Closed by the cancel",
  interrupted: "Closed: Marasi stopped it",
};
/** A connection's state in a few words: "Open", or why it closed. */
export const stateText = (connection) => (isOpen(connection) ? "Open" : (CLOSED[connection?.Reason] ?? "Closed"));

/** What a connection speaks: "TLS · HTTP/2", or "" for a plain socket. */
export const kindText = ({ TLS, Protocol }) => [TLS && "TLS", Protocol === "h2" && "HTTP/2"].filter(Boolean).join(" · ");

/** A connection in a line under its name: "a.test:443 · Open · TLS · HTTP/2", its address only when the name has another. */
export const aboutText = (connection) => [unnamedAddress(connection), stateText(connection), kindText(connection)].filter(Boolean).join(" · ");

/** The ALPN list a connection offered and what the origin chose: "h2,http/1.1 → h2", or "" without a list. */
export function settledALPN({ ALPN, Chose }) {
  if (!ALPN) return "";
  return ALPN.length ? `${ALPN.join(",")} → ${Chose || "none"}` : "none";
}

/** The body that opens a closed connection's target again, with the same settings and name. */
export const reopenBody = ({ Host, Port, TLS, SNI, ALPN, Protocol, Name }) => ({
  host: Host,
  port: Port,
  tls: TLS,
  ...(SNI && { sni: SNI }),
  ...(ALPN && { alpn: ALPN }),
  ...(Protocol && { protocol: Protocol }),
  name: Name,
});

/**
 * Why a draft can't be launched over `connection`, as Marasi would refuse
 * it, or null. `raw` is the request's text and `exact` whether its bytes go
 * out as a raw launch.
 */
export function connectionProblem(connection, { raw, exact }) {
  if (!isOpen(connection)) return stateText(connection);
  if (connection.Protocol === "h2") {
    if (exact) return "HTTP/2 connection: no raw bytes";
    return isHTTP2(raw) ? null : "HTTP/2 connection: needs an HTTP/2 request";
  }
  if (exact) return null;
  if (connection.Chose && !connection.Chose.startsWith("http/1.")) return `The origin chose ${connection.Chose}: raw only`;
  return isHTTP2(raw) ? "Not an HTTP/2 connection" : null;
}

const REFUSED = { connection_busy: "Connection busy", connection_closed: "Connection closed" };
/** A launch's refusal over its connection in two words, or null for any other failure. */
export const connectionRefusal = (err) => REFUSED[err?.code] ?? null;
