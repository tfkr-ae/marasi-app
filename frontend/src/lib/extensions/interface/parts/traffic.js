// Stored traffic and what the researcher adds to it: highlights, notes and
// metadata. Marasi's Lua API names the methods, arguments and results.
import { get } from "svelte/store";
import { fields, id, isNil, json, listOf, object, oneOf, string, whole } from "../arguments.js";
import { refuse } from "../refusal.js";
import { send } from "../request.js";
import { toPair, toSummary } from "../shapes.js";

const READ = "traffic:read";
const WRITE = "traffic:write";

const QUERY = {
  query: string,
  q: string,
  exclude: listOf(string),
  exclude_source: listOf(oneOf("armory", "launchpad", "rig")),
  as_of: id,
};
const LIST = { ...QUERY, order_by: string, cursor: string, direction: oneOf("forward", "backward"), limit: whole(1, 500) };
const COUNT = { ...QUERY, after: id };

/** `options` as the parameters of a traffic route, which calls the query `q`. */
export function queryOf(options, checks) {
  const { query, ...rest } = fields(options, checks);
  return query === undefined ? rest : { ...rest, q: query };
}

const path = (pair) => `/traffic/${id(pair, "id")}`;
// Without its raw messages, which can be large.
const head = (mount, pair) => send(mount, "GET", path(pair), { query: { raw: false } });

// What `traffic.on` can listen to, by Marasi's event names. They tell what
// changed, never a message's content.
const EVENTS = new Map([
  ["request", "traffic.request"],
  ["response", "traffic.response"],
  ["changed", "traffic.changed"],
  ["metadata.updated", "metadata.updated"],
  ["note.updated", "note.updated"],
  ["note.deleted", "note.deleted"],
]);

export const traffic = {
  operations: {
    "traffic.list": {
      permission: READ,
      async run(mount, options) {
        const { items, next_cursor, prev_cursor, as_of, index } = await send(mount, "GET", "/traffic", { query: queryOf(options, LIST) });
        // The route gives a page back to front.
        return { items: items.map(toSummary).reverse(), next_cursor, prev_cursor, as_of, index };
      },
    },
    "traffic.count": {
      permission: READ,
      async run(mount, options) {
        const { count, capped, index } = await send(mount, "GET", "/traffic/count", { query: queryOf(options, COUNT) });
        return { count, capped, index };
      },
    },
    "traffic.get": { permission: READ, run: async (mount, pair) => toPair(await send(mount, "GET", path(pair))) },
    "traffic.get_metadata": { permission: READ, run: (mount, pair) => send(mount, "GET", `${path(pair)}/metadata`) },
    // The note's own route can't tell a pair without one from a pair that is gone.
    "traffic.get_note": { permission: READ, run: async (mount, pair) => (await head(mount, pair)).note || null },
    "traffic.highlight_labels": {
      permission: READ,
      run: (mount) => Object.fromEntries((get(mount.app.highlights) ?? []).map(({ number, label }) => [number, label])),
    },
    "traffic.set_highlight": {
      permission: WRITE,
      async run(mount, pair, highlight) {
        const ids = [id(pair, "id")];
        const value = isNil(highlight) ? null : whole(1, 8)(highlight, "highlight");
        // A bulk change passes over a pair that is gone.
        await head(mount, pair);
        await send(mount, "POST", "/traffic/bulk/highlight", { body: { selection: { ids }, highlight: value } });
      },
    },
    "traffic.set_metadata": {
      permission: WRITE,
      async run(mount, pair, metadata) {
        await send(mount, "PUT", `${path(pair)}/metadata`, { body: json(object(metadata, "metadata"), "metadata") });
      },
    },
    "traffic.set_note": {
      permission: WRITE,
      async run(mount, pair, note) {
        const at = `/notes/${id(pair, "id")}`;
        if (!isNil(note) && string(note, "note")) {
          await send(mount, "PUT", at, { body: { note } });
          return;
        }
        try {
          await send(mount, "DELETE", at);
        } catch (err) {
          if (err?.status !== 404) throw err;
          // It has none to clear, unless the pair itself is gone.
          await head(mount, pair);
        }
      },
    },
  },
  sources: {
    traffic: {
      permission: READ,
      listen(mount, name, forward) {
        if (!EVENTS.has(name)) throw refuse("unknown_event", `traffic has no event ${name}, only: ${[...EVENTS.keys()].join(", ")}`);
        return mount.app.service.on(EVENTS.get(name), forward);
      },
    },
  },
};
