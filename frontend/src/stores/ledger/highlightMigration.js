// Migrates legacy hex highlights (`metadata.highlight`) written by releases
// up to 14.10.2026 to numeric highlights (`pair_highlight`, 1-8) over the
// control API, once per project. Marasi's migration 00017 leaves this
// conversion to marasi-app.
import { createClientSettings } from "../clientSettingsApi.js";
import { boundAction } from "../../lib/service/boundAction.js";

/** The project client setting recording that old highlights were migrated. */
export const HIGHLIGHTS_MIGRATED_KEY = "ledger.highlight_migrated";

/** Maps each legacy hex colour to its highlight number (1-8). */
export const OLD_HIGHLIGHTS = [
  { hex: "#EF4444", number: 1 },
  { hex: "#EAB308", number: 3 },
  { hex: "#22C55E", number: 4 },
  { hex: "#3B82F6", number: 6 },
  { hex: "#A855F7", number: 7 },
];

/**
 * Turns the open project's legacy `metadata.highlight` values into numeric
 * highlights (1-8), clears `metadata.highlight`, and marks the project as
 * migrated. Pairs that already have a numeric highlight keep it. Each step is
 * idempotent, so an interrupted migration resumes on the next project open.
 */
export async function migrateOldHighlights(client) {
  const settings = createClientSettings(client);
  const action = boundAction(client.bind?.());
  const existing = await action.step(() => settings.get(HIGHLIGHTS_MIGRATED_KEY));
  if (existing !== null) return { ran: false, highlighted: 0, cleared: 0 };

  // Check whether any pair still carries metadata.highlight before issuing
  // bulk writes so fresh projects only pay one cheap query.
  const page = await action.step(() => client.get("/traffic", { q: "metadata.highlight:*", limit: 1 }));
  const asOf = page?.as_of ?? null;
  let highlighted = 0;
  let cleared = 0;

  if (asOf && (page?.items?.length ?? 0) > 0) {
    for (const { hex, number } of OLD_HIGHLIGHTS) {
      const res = await action.step(() =>
        client.post("/traffic/bulk/highlight", {
          selection: { query: `metadata.highlight = "${hex}" AND NOT highlight:*`, as_of: asOf },
          highlight: number,
        }),
      );
      highlighted += res?.count ?? 0;
    }
    const clearedRes = await action.step(() =>
      client.post("/traffic/bulk/metadata", {
        selection: { query: "metadata.highlight:*", as_of: asOf },
        key: "highlight",
        clear: true,
      }),
    );
    cleared = clearedRes?.count ?? 0;
  }

  await action.step(() => settings.set(HIGHLIGHTS_MIGRATED_KEY, true));
  return { ran: true, highlighted, cleared };
}
