// The content-type exclusion: the content types the Ledger, its counts, the
// sitemap and saved-query counts leave out. The app default lives in the
// app config (a Go binding); a project that edits its list keeps its own in
// the client setting `ledger.exclusion` (projectList.js).
//
// The service applies no exclusion by itself, so every traffic read passes
// the project's effective list as `exclude`, with its hidden sources
// (sourceExclusion.js).
import { normalizeContentType } from "../lib/ledger/contentTypes.js";
import { createProjectList } from "./projectList.js";

/** The project setting that holds the project's own exclusion. */
export const EXCLUSION_KEY = "ledger.exclusion";

/** Lowercased, without parameters, deduplicated: as Marasi stores it. */
export function normalizeExclusion(types) {
  return [...new Set((types ?? []).map(normalizeContentType).filter(Boolean))];
}

/**
 * The exclusion over `client`, with the app default from `appConfig`
 * (`getDefaultExclusion()`, `setDefaultExclusion(types)`).
 */
export function createExclusion(client, appConfig) {
  return createProjectList(client, {
    key: EXCLUSION_KEY,
    normalize: normalizeExclusion,
    getDefault: () => appConfig.getDefaultExclusion(),
    setDefault: (types) => appConfig.setDefaultExclusion(types),
  });
}
