// A call of an operation to the control API, with both tokens.
import { headersOf } from "../../../stores/extensionsApi.js";

/** Calls `method path` for `mount`. Takes the service client's own options. */
export const send = (mount, method, path, { headers, ...options } = {}) =>
  mount.call(`${method} ${path}`, (link, tokens) => link.request(method, path, { ...options, headers: { ...headers, ...headersOf(tokens) } }));
