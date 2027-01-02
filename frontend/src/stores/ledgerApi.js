// The Ledger's api over the service client: the object createLedgerStore
// takes, each call a control API route (or a few) mapped to the shapes the
// store reads. What the Ledger hides is the app's: `exclusion`
// (contentTypeExclusion.js) and `sources` (sourceExclusion.js) go with every
// traffic read.
import { SOURCES } from "../lib/ledger/sources.js";
import { createLedgerExclusion } from "./sourceExclusion.js";
import { countTraffic, orNull, readPair, readPairMetadata, readTraffic, toDetails } from "./trafficApi.js";

// The body key that names a link target, by the store's target kind.
const TARGET_KEYS = { launchpad: "launchpad_id", finding: "finding_id", test_case: "test_case_id" };

function targetBody(target) {
  const key = TARGET_KEYS[target.Kind];
  if (!key) throw new Error(`Unknown link target: ${target.Kind}`);
  return { [key]: target.ID };
}

/**
 * A websocket.opened, .closed or .handshake_ended event as the upgrade
 * row's patch reads it (webSocketMetadataPatch): fields the event lacks
 * stay out.
 */
export function toUpgradeEvent(conn) {
  const event = { RequestID: conn.request_id, State: conn.state };
  if (conn.transport !== undefined) event.Transport = conn.transport;
  if (conn.close_code !== undefined) event.CloseCode = conn.close_code;
  if (conn.close_reason !== undefined) event.CloseReason = conn.close_reason;
  return event;
}

export function createLedgerApi(client, { exclusion, sources }) {
  const hides = createLedgerExclusion(exclusion, sources);
  // What a read leaves out: nothing, a list of its own, or what the project hides.
  const excluded = async ({ IgnoreExclusion, Exclusion }) =>
    IgnoreExclusion ? { types: [], sources: [] } : (Exclusion ?? (await hides.effective()));
  // A bulk change: resolves to how many pairs changed.
  const bulk = async (route, body) => (await client.post(`/traffic/bulk/${route}`, body)).count;

  return {
    /** The client bound to its connection now, for a multi-step action (boundAction.js). */
    bind: () => client.bind?.(),
    // A page of the live view or of a query's results:
    // { Query, OrderBy, Cursor, Direction, AsOf, Limit, IgnoreExclusion,
    // Exclusion }. Its `Excluded` is what it left out, { types, sources }:
    // `Exclusion` when given, as later pages of the same results pass, else
    // what the project hides now.
    queryTraffic: async (request, options) => {
      const Excluded = await excluded(request);
      return { ...(await readTraffic(client, request, Excluded, options)), Excluded };
    },
    /** The id of the newest pair in the project, "" when it has none. */
    newestID: async (options) => (await client.get("/traffic", { limit: 1 }, options)).as_of ?? "",
    // after: "" counts every match, else only pairs captured after that id.
    // options: { AsOf, IgnoreExclusion, Exclusion }; AsOf counts only pairs up
    // to it, and Exclusion, { types, sources }, stands in for what the project
    // hides, as the results' and a selection's own do.
    // callOptions: optional `{ signal }` for HTTP cancellation.
    countTraffic: async (query, after, options = {}, callOptions) =>
      countTraffic(
        client,
        { query, after, asOf: options.AsOf, matchedIn: options.MatchedIn ?? [] },
        await excluded(options),
        callOptions,
      ),
    /** Reads the project's exclusions afresh on the next read. */
    forgetExclusion: () => {
      exclusion.forget();
      sources.forget();
    },
    invalidateExclusion: () => exclusion.invalidate(),
    invalidateSources: () => sources.invalidate(),

    getExclusion: () => exclusion.effective(),
    setExclusion: (types) => exclusion.set(types),
    // False when the project follows the app default.
    hasOwnExclusion: () => exclusion.hasOwn(),
    resetExclusion: () => exclusion.reset(),
    getDefaultExclusion: () => exclusion.getDefault(),
    setDefaultExclusion: (types) => exclusion.setDefault(types),

    // The project's hidden sources: { sources, own, supported }. `supported`
    // is false on a Marasi that can't hide any.
    getSources: () => sources.read(),
    setSources: (list) => sources.set(list),
    resetSources: () => sources.reset(),
    getDefaultSources: () => sources.getDefault(),
    setDefaultSources: (list) => sources.setDefault(list),

    // The pairs per content type, without the hidden sources' pairs, and in
    // `Sources` each source's own pairs of any type ({} when Marasi can't
    // tell them apart). A source's are all the pairs less those left once it
    // is excluded; these counts, unlike /traffic/count's, have no cap.
    async countContentTypes() {
      const { sources: hidden, supported, supportedSources } = await sources.read();
      const countable = supported
        ? SOURCES.filter(({ id }) => !supportedSources || supportedSources.includes(id))
        : [];
      const reads = new Map();
      const read = (excluded) => {
        const key = excluded.join();
        if (!reads.has(key)) {
          reads.set(key, client.get("/traffic/content-types", excluded.length ? { exclude_source: excluded } : undefined));
        }
        return reads.get(key);
      };
      const total = async (excluded) => ((await read(excluded)).items ?? []).reduce((sum, item) => sum + item.count, 0);
      const [counted, ...from] = await Promise.all([
        read(hidden),
        ...countable.map(async ({ id }) => {
          const [all, rest] = await Promise.all([total([]), total([id])]);
          return [id, Math.max(0, all - rest)];
        }),
      ]);
      return {
        Sources: Object.fromEntries(from),
        Counts: (counted.items ?? []).map((item) => ({ ContentType: item.content_type, Count: item.count })),
        Complete: { sitemap: counted.sitemap?.complete ?? true },
      };
    },
    // The full pair, or null when it's gone. Through `link`, a bind(), when given.
    getRawDetails: async (id, { signal, link } = {}) => {
      const pair = await readPair(client, id, { signal, link });
      return pair && toDetails(pair);
    },
    getMetadata: (id) => readPairMetadata(client, id),
    // "" when the pair has no note.
    getNote: async (id) => (await orNull(client.get(`/notes/${id}`)))?.note ?? "",
    // The service refuses an empty note: emptying it deletes it.
    updateNote: async (id, text) => {
      if (text === "") await client.del(`/notes/${id}`);
      else await client.put(`/notes/${id}`, { note: text });
    },

    // A selection is Marasi's: { ids }, or { query, exclusion,
    // source_exclusion, as_of } after ⌘A. Each bulk call resolves to how many pairs changed.
    setHighlight: (selection, highlight) => bulk("highlight", { selection, highlight }),
    // target: { Kind: "launchpad" | "finding" | "test_case", ID }.
    linkTraffic: (selection, target) => bulk("link", { selection, ...targetBody(target) }),
    unlinkTraffic: (selection, target) => bulk("unlink", { selection, ...targetBody(target) }),
    appendNote: (selection, text) => bulk("note", { selection, append: text }),
    clearNotes: (selection) => bulk("note", { selection, clear: true }),
    deleteTraffic: (selection) => bulk("delete", { selection }),

    // Resolves to the new launchpad's id.
    createLaunchpad: async (name, description) => (await client.post("/launchpad", { name, description })).id,
    deleteLaunchpad: (id) => client.del(`/launchpad/${id}`),
  };
}
