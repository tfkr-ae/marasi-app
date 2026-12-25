// Shared in-memory Marasi fake for launchpadMove.test.js and launchpadMoveDraft.test.js.
export const entry = (id) => ({ ID: id, Method: "GET", Path: `/${id}`, StatusCode: 200 });
export const rawOf = (id) => `GET /${id} HTTP/1.1\n\n`;

// lp1 ("Login") holds a to e, lp2 ("Search") holds x, lp3 holds y.
// moveEntries moves like Marasi, or throws `refuse` when set.
export function fakeMarasi() {
  const lists = { lp1: ["a", "b", "c", "d", "e"], lp2: ["x"], lp3: ["y"] };
  const names = { lp1: "Login", lp2: "Search", lp3: "lp3" };
  const fake = {
    calls: [],
    refuse: null,
    lists,
    api: {
      getLaunchpads: async () =>
        ["lp1", "lp2", "lp3"].map((id) => ({
          ID: id,
          Name: names[id],
          Description: "",
          EntryCount: lists[id].length,
        })),
      getEntries: async (id) => (lists[id] || []).map(entry),
      getRawDetails: async (id) => ({ Request: { ID: id, Raw: rawOf(id) }, Response: null }),
      pendingLaunches: async () => [],
      launchConnections: async () => [],
      // Every launch is "L", listed last in its launchpad at once.
      launch: async (raw, launchpadId) => {
        lists[launchpadId].push("L");
        return "L";
      },
      moveEntries: async (sourceId, targetId, ids, before) => {
        fake.calls.push([sourceId, targetId, ids, before]);
        if (fake.refuse) throw fake.refuse;
        lists[sourceId] = lists[sourceId].filter((id) => !ids.includes(id));
        const rest = lists[targetId];
        const at = before ? rest.indexOf(before) : rest.length;
        lists[targetId] = [...rest.slice(0, at), ...ids, ...rest.slice(at)];
        return ids;
      },
    },
  };
  return fake;
}
