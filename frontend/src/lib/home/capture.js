// The capture checklist (GLOSSARY): what an empty Home shows in place of the
// figures until the project's first pair, from plain values, so it can be
// tested without the stores. The Ledger's empty table reads the same facts.

import { listenerEndpoint } from "../listenerInterfaces.js";

const WILDCARDS = ["", "0.0.0.0", "::"];
const isLoopback = (address) => address === "::1" || address === "localhost" || address.startsWith("127.");

/**
 * The address a client sets as its proxy, or null while the listener is off.
 * A listener on every interface isn't an address to type, so it reads as
 * loopback on this machine and as the service's host on a remote.
 */
export function proxyAddress(listener, connection) {
  if (!listener?.status) return null;
  if (!WILDCARDS.includes(listener.address)) return listenerEndpoint(listener);
  let address = "127.0.0.1";
  if (connection?.kind === "remote") {
    try {
      address = new URL(connection.url).hostname.replace(/^\[(.*)\]$/, "$1");
    } catch {
      return listenerEndpoint(listener);
    }
  }
  return listenerEndpoint({ address, port: listener.port });
}

/**
 * The checklist of a project, or null when Home shows its figures: once it
 * has a pair, and until its counts and listener have been read, so a project
 * with traffic never flashes it.
 *
 * Returns { listening, proxy, remoteOnly, captured }: `proxy` is
 * proxyAddress, `remoteOnly` that only the service's own machine reaches it.
 * `captured` is true while `holding`: Home keeps the checklist up for a
 * moment after the first pair, its steps ticked.
 */
export function captureChecklist({ dashboard, listener, listenerRead, connection }, { holding = false } = {}) {
  if (!dashboard || !listenerRead) return null;
  const captured = dashboard.requests > 0;
  if (captured && !holding) return null;
  return {
    listening: Boolean(listener.status),
    proxy: proxyAddress(listener, connection),
    remoteOnly: connection?.kind === "remote" && Boolean(listener.status) && isLoopback(listener.address),
    captured,
  };
}
