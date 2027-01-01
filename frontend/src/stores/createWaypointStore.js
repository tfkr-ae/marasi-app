// Waypoints: the project's hosts-style waypoints text and active mappings, as
// Settings shows them. The store calls the service's waypoint routes through
// the client it is given (the app's service client, or a fake in tests); it is
// small enough to be its own adapter. Every write answers with `{items, text}`,
// and so do the waypoint.* events other clients cause.
import { writable } from "svelte/store";

const emptyState = () => ({
  text: "",
  items: [],
  loaded: false,
  remoteRevision: 0,
  dirty: false,
});

function toItems(payload) {
  return Array.isArray(payload?.items)
    ? payload.items.map((item) => ({ hostname: item.hostname, override: item.override }))
    : [];
}

function toText(payload, items) {
  if (typeof payload?.text === "string") return payload.text;
  return items.map((item) => `${item.override} ${item.hostname}`).join("\n");
}

function sameItems(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].hostname !== b[i].hostname || a[i].override !== b[i].override) return false;
  }
  return true;
}

export function createWaypointStore(client) {
  const { subscribe, set, update } = writable(emptyState());
  // Bumped by clear, so a load or save a project switch superseded drops its answer.
  let run = 0;

  function apply(payload, { isRemote = false, clearDirty = false } = {}) {
    const items = toItems(payload);
    const text = toText(payload, items);
    update((state) => {
      const changed = text !== state.text || !sameItems(items, state.items);
      const bumpRemote = isRemote && changed;
      return {
        text,
        items,
        loaded: true,
        remoteRevision: bumpRemote ? state.remoteRevision + 1 : state.remoteRevision,
        dirty: clearDirty ? false : state.dirty,
      };
    });
  }

  return {
    subscribe,
    clear: () => {
      run++;
      set(emptyState());
    },
    setDirty: (dirty) => {
      const next = Boolean(dirty);
      update((state) => (state.dirty === next ? state : { ...state, dirty: next }));
    },
    async load() {
      const thisRun = run;
      const data = await client.get("/waypoint");
      if (thisRun !== run) return;
      update((state) => {
        const items = toItems(data);
        const text = toText(data, items);
        // A resync after the project already loaded (e.g. SSE reconnect) acts
        // like a remote update when the saved text changed.
        const changed = state.loaded && (text !== state.text || !sameItems(items, state.items));
        return {
          text,
          items,
          loaded: true,
          remoteRevision: changed ? state.remoteRevision + 1 : state.remoteRevision,
          dirty: state.dirty,
        };
      });
    },
    async saveText(text) {
      const thisRun = run;
      const link = client.bind?.() ?? client;
      const data = await link.put("/waypoint/text", { text });
      if (thisRun === run) apply(data, { clearDirty: true });
      return data;
    },

    // Adds the waypoint, or updates the one the service already has for
    // `hostname` (it refuses to add that one twice). Both requests go
    // through one binding, so a switch before the refusal lands updates
    // nothing on the next connection.
    async save(hostname, override) {
      const thisRun = run;
      const link = client.bind?.() ?? client;
      const waypoint = { hostname, override };
      let data;
      try {
        data = await link.post("/waypoint", waypoint);
      } catch (err) {
        if (err?.code !== "waypoint_already_exists") throw err;
        data = await link.post("/waypoint/update", waypoint);
      }
      if (thisRun === run) apply(data, { clearDirty: true });
      return data;
    },
    async remove(hostname) {
      const thisRun = run;
      const link = client.bind?.() ?? client;
      const data = await link.del("/waypoint", { hostname });
      if (thisRun === run) apply(data, { clearDirty: true });
      return data;
    },

    onChanged: (payload) => apply(payload, { isRemote: true }),
  };
}
