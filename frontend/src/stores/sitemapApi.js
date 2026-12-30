// The sitemap's api over the service client: POST /traffic/sitemap/levels,
// mapped to what createSitemapStore reads, enforcing a query selection's
// as_of and letting matching mode's counts stand in for the totals.
import { normalizeExclusion } from "./contentTypeExclusion.js";
import { queryErrorOf } from "./trafficApi.js";

function toChild(item, matching) {
  // Matching mode counts only the matches, so they are the counts.
  const matched = matching && item.matching != null;
  return {
    Name: item.name,
    Segment: item.segment,
    Pairs: matched ? item.matching : item.pairs,
    Errors: matched ? (item.matching_errors ?? item.errors) : item.errors,
    HasChildren: item.has_children,
    Matching: matched ? null : (item.matching ?? null),
    InScope: item.in_scope !== false,
  };
}

export function createSitemapApi(client) {
  // { Nodes, Cursors, Limit, Query, AsOf, Matching, Exclusion, Sources } →
  // { Levels: [{ Node, Children, NextCursor, Missing }], Complete, QueryError }.
  async function listSitemapLevels(req, callOptions) {
    const list = normalizeExclusion(req.Exclusion);
    // The all-traffic counts and the selection's matches each take their own.
    // An older Marasi, which refuses the field, never has sources to send.
    const excluded = { exclusion: list, ...(req.Sources?.length ? { source_exclusion: req.Sources } : {}) };
    const body = { nodes: req.Nodes, scope: req.Matching ? "matching" : "all", ...excluded };
    if (req.Query) {
      if (!req.AsOf) throw new Error("a query needs the results' as_of");
      body.selection = { query: req.Query, ...excluded, as_of: req.AsOf };
    }
    if (req.Cursors && Object.keys(req.Cursors).length) body.cursors = req.Cursors;
    body.limit = req.Limit;
    let answer;
    try {
      answer = await client.post("/traffic/sitemap/levels", body, undefined, { signal: callOptions?.signal });
    } catch (err) {
      const queryError = queryErrorOf(err);
      if (queryError) return { Levels: [], Complete: true, QueryError: queryError };
      throw err;
    }
    return {
      Levels: (answer.levels ?? []).map((level) => ({
        Node: level.node,
        Children: (level.items ?? []).map((item) => toChild(item, req.Matching)),
        NextCursor: level.next_cursor ?? null,
        Missing: Boolean(level.missing),
      })),
      Complete: answer.sitemap?.complete ?? true,
      QueryError: null,
    };
  }

  return { listSitemapLevels };
}
