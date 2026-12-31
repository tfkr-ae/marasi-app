// What an intercepted item doesn't carry itself, read once per item: the
// stored request a held response answers (GET /traffic/{id}), a stream
// message's or trailer block's pair (read once per pair), and a WebSocket
// message's connection. A held request has neither: Marasi stores it only
// once it is forwarded.
import { writable } from "svelte/store";
import { burstSchedule, eventBatch } from "../../stores/eventBatch.js";

const ZERO_ID = "00000000-0000-0000-0000-000000000000";
const isId = (id) => typeof id === "string" && id !== "" && id !== ZERO_ID;

const RETRIES = 3;

const isStreamItem = (item) => item.Type === "stream" || item.Type === "trailer";
const RETRY_MS = 500;

/**
 * `api` is { getRow(id, { raw }), getConnection(requestId), getConnectionByID(id) }:
 * a pair's request, with its raw text only when `raw`, and a connection by
 * its upgrade request's id, or by its own. The store maps
 * "<Type>:<ID>" to { request } or { connection }; keyOf gives the key.
 * Contexts that land together join it in one update.
 */
export function createItemContext(api, { schedule = burstSchedule() } = {}) {
  const store = writable({});
  const land = eventBatch((entries) => store.update((byKey) => ({ ...byKey, ...Object.fromEntries(entries) })), schedule);
  const asked = new Set();

  async function read(item, key, attempt = 0) {
    let context = null;
    try {
      if (item.Type === "response" || isStreamItem(item)) {
        const row = isStreamItem(item) ? await api.getRow(item.PairID) : await api.getRow(item.ID, { raw: true });
        if (row?.Request) context = { request: row.Request };
      } else {
        // The stored connection is found by its upgrade request's id, a
        // live one by its own id.
        const connection =
          (isId(item.RequestID) && (await api.getConnection(item.RequestID))) ||
          (isId(item.ConnectionID) && (await api.getConnectionByID(item.ConnectionID)));
        if (connection) context = { connection };
      }
    } catch (err) {
      console.error("Reading a Checkpoint item's context failed:", err);
    }
    if (context) {
      land([key, context]);
    } else if (attempt + 1 < RETRIES) {
      // A response can be held before its request's write lands.
      setTimeout(() => read(item, key, attempt + 1), RETRY_MS);
    }
  }

  /** Reads the context of each item not read yet. */
  function load(items) {
    for (const item of items) {
      if (item.Type === "request") continue;
      const key = keyOf(item);
      if (asked.has(key)) continue;
      asked.add(key);
      read(item, key);
    }
  }

  /** Forgets cached contexts, e.g. on a project switch. */
  function clear() {
    asked.clear();
    land.clear();
    store.set({});
  }

  return { subscribe: store.subscribe, load, clear };
}

/**
 * The context store's key for an item; a held response reuses its request's
 * id, and a pair's stream messages and trailer blocks share the pair's key.
 */
export const keyOf = (item) => (isStreamItem(item) ? `pair:${item.PairID}` : `${item.Type}:${item.ID}`);
