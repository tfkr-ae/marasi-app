// A selection's pair ids, for a call that takes ids and no query.
import { serviceError } from "../lib/service/errors.js";
import { readTraffic } from "./trafficApi.js";

/**
 * The ids of `selection`, in Marasi's shape: `{ ids }`, or `{ query,
 * exclusion, source_exclusion, as_of }` after ⌘A, which is read. Reads at most one more than
 * `max`, so a longer answer means it holds too many. Rejects while the
 * search index is still building, as the query would miss pairs.
 */
export async function selectionIds(client, selection, max) {
  if (selection.ids) return selection.ids.map(String);
  const { query = "", exclusion, source_exclusion, as_of } = selection;
  const page = await readTraffic(client.bind(), { Query: query, AsOf: as_of, Limit: max + 1 }, {
    types: exclusion,
    sources: source_exclusion,
  });
  if (page.QueryError || (query && !page.IndexComplete)) {
    const message = page.QueryError?.Message ?? "Search index still building";
    throw serviceError({ method: "GET", path: "/traffic", status: 409, body: { error: "selection_incomplete", message } });
  }
  return page.Items.map((row) => String(row.ID));
}
