// The record view's evidence list folds to a narrow column: pair numbers
// and status codes, or Artifact icons. Each folded row carries the full
// row in its tooltip.
import { formatSize } from "./artifacts.js";

/** A folded request row's tooltip: method, host and path, and status. */
export function requestTip(pair) {
  const request = pair?.Request ?? {};
  const status = pair?.Response?.StatusCode;
  return `${request.Method ?? ""} ${request.Host ?? ""}${request.Path ?? ""}${status ? ` → ${status}` : ""}`.trim();
}

/** A folded Artifact's tooltip: its filename and size. */
export const artifactTip = (artifact) => `${artifact?.Filename ?? ""} (${formatSize(artifact?.Size)})`;
