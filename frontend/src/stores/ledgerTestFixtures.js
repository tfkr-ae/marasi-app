// Shared one-page Ledger fake API and pair builder for ledgerLayout.test.js
// and ledgerSelection.test.js.
export function fakeApi({ liveView = [], exclusion = [], results = {} } = {}) {
  const listed = () =>
    [...liveView].reverse().filter((pair) => !exclusion.includes(pair.ContentType));
  return {
    getExclusion: async () => [...exclusion],
    hasOwnExclusion: async () => true,
    getSources: async () => ({ sources: [], own: false, supported: true }),
    setExclusion: async (types) => {
      exclusion = [...types];
    },
    queryTraffic: async ({ Query }) => ({
      ...(Query === ""
        ? { Items: listed().map((pair) => ({ ...pair })), NextCursor: null, AsOf: "z", IndexComplete: true }
        : results[Query] ?? { Items: [], NextCursor: null, IndexComplete: true }),
      Excluded: { types: [...exclusion], sources: [] },
    }),
    newestID: async () => "z",
    countTraffic: async (query, after, { IgnoreExclusion } = {}) => ({
      Count: query === "" ? (IgnoreExclusion ? liveView.length : listed().length) : 0,
      Capped: false,
      IndexComplete: true,
    }),
  };
}

export const pair = (id, extra = {}) => ({ ID: id, Method: "GET", Path: `/${id}`, ...extra });
