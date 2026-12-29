// Shared pure helpers for Workshop → Rigs Route Tester (`RigRouteTester.svelte`),
// pairing with `extensionRoutes` (`stores/createExtensionRoutes.js`).
import { durationText } from "../launchpad/format.js";
import { json as prettifyJson } from "../prettify/json.js";

/**
 * Validates and prettifies JSON route input without mutating key order,
 * number literals, or escapes (`lib/prettify/json.js`). Blank input normalizes
 * to `"{}"`.
 */
export function prettifyRouteInput(text) {
  const source = String(text ?? "");
  if (!source.trim()) return { ok: true, text: "{}" };
  try {
    JSON.parse(source);
  } catch {
    return { ok: false, error: "Not valid JSON" };
  }
  return { ok: true, text: prettifyJson(source) };
}

/** Formats a route result's status and latency metadata for the response header. */
export function routeResultMeta(result) {
  if (!result) return null;
  return {
    ok: Boolean(result.ok),
    status: result.status ?? null,
    latency: durationText(result.ms) || (Number.isFinite(result.ms) ? `${Math.round(result.ms)} ms` : ""),
  };
}
