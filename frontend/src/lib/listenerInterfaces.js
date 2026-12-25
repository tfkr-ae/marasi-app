// The listener modal's interfaces are the service host's (GET
// /listener/interfaces), so a remote connection offers the remote's
// addresses. They come as the control listener's share picker lists them:
// every address, then all interfaces (0.0.0.0), then loopback.
import { ALL, interfaceOptions } from "./connection/sharing.js";

/** The modal's options, `{address, label}`, from the service host's interfaces. */
export async function listenerOptions(client) {
  const answer = await client.get("/listener/interfaces");
  return interfaceOptions(answer?.items ?? []);
}

/** Whether `address` binds every interface (0.0.0.0, ::, or [::]). */
export const unspecified = (address) => address === "::" || address === "[::]" || address === ALL;

/** The index of `address` among `options`, or 0 when it isn't there. */
export function startingInterface(options, address) {
  const wanted = unspecified(address) ? ALL : address;
  return Math.max(0, options.findIndex((option) => option.address === wanted));
}

/**
 * Where the listener starts: the running listener, else the last active
 * listener in this session, else the app's default listener
 * (default_address, default_port).
 */
export function listenerStart(listener, config, lastListener = null) {
  if (listener?.status) return { address: listener.address, port: listener.port };
  if (lastListener?.address && lastListener?.port) {
    return { address: lastListener.address, port: String(lastListener.port) };
  }
  return { address: config?.DefaultAddress || "127.0.0.1", port: config?.DefaultPort || "8080" };
}

/** A running listener `{address, port}` as host:port, an IPv6 host in brackets. */
export function listenerEndpoint({ address, port }) {
  return address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`;
}
