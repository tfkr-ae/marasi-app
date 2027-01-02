// Launchpads and their entries. Marasi's Lua API names the methods, arguments
// and results. A launch isn't here: the control API can't mark it as the
// extension's, which its own Extension route can.
import { fields, filled, id, listOf, string } from "../arguments.js";
import { refuse } from "../refusal.js";
import { send } from "../request.js";
import { toSummary } from "../shapes.js";
import { queryOf } from "./traffic.js";

const READ = "launchpad:read";
const WRITE = "launchpad:write";

const FIELDS = { name: filled, description: string };
const QUERY = { query: string, q: string, exclude: listOf(string), order_by: string };
const MOVE = { request_ids: listOf(id), target_launchpad_id: id, before_request_id: id };

const at = (launchpad) => `/launchpad/${id(launchpad, "id")}`;
const entry = (launchpad, request) => `${at(launchpad)}/link/${id(request, "request_id")}`;
const list = async (mount) => (await send(mount, "GET", "/launchpad")).items;

const EVENTS = new Map([
  ["created", "launchpad.created"],
  ["updated", "launchpad.updated"],
  ["deleted", "launchpad.deleted"],
  ["linked", "launchpad.linked"],
  ["unlinked", "launchpad.unlinked"],
  ["entry_renamed", "launchpad.entry_renamed"],
  ["entries_moved", "launchpad.entries_moved"],
]);

export const launchpad = {
  operations: {
    "launchpad.list": { permission: READ, run: list },
    "launchpad.get": {
      permission: READ,
      async run(mount, launchpad, options) {
        const path = at(launchpad);
        const query = queryOf(options, QUERY);
        // Only the list has an entry count and a last status code.
        const [{ items, index, ...summary }, all] = await Promise.all([send(mount, "GET", path, { query }), list(mount)]);
        const listed = all.find((pad) => pad.id === summary.id);
        if (!listed) throw refuse("not_found", "not found");
        return { ...listed, items: items.map(toSummary), index };
      },
    },
    "launchpad.create": {
      permission: WRITE,
      run(mount, name, description) {
        const given = typeof name === "string" ? { name, description } : name;
        return send(mount, "POST", "/launchpad", { body: fields(given, FIELDS, { what: "name", required: ["name"] }) });
      },
    },
    "launchpad.update": {
      permission: WRITE,
      run: (mount, launchpad, given) => send(mount, "POST", at(launchpad), { body: fields(given, FIELDS, { what: "fields" }) }),
    },
    "launchpad.delete": { permission: WRITE, run: async (mount, launchpad) => void (await send(mount, "DELETE", at(launchpad))) },
    "launchpad.link": {
      permission: WRITE,
      run: async (mount, launchpad, request) => void (await send(mount, "POST", `${at(launchpad)}/link`, { body: { request_id: id(request, "request_id") } })),
    },
    "launchpad.unlink": { permission: WRITE, run: async (mount, launchpad, request) => void (await send(mount, "DELETE", entry(launchpad, request))) },
    "launchpad.rename_entry": {
      permission: WRITE,
      run: async (mount, launchpad, request, name) => void (await send(mount, "POST", entry(launchpad, request), { body: { name: string(name, "name") } })),
    },
    "launchpad.move_entries": {
      permission: WRITE,
      async run(mount, launchpad, options) {
        const path = `${at(launchpad)}/move`;
        const body = fields(options, MOVE, { required: ["request_ids"] });
        if (!body.request_ids.length) throw refuse("invalid_argument", "request_ids must name at least one");
        return (await send(mount, "POST", path, { body })).request_ids;
      },
    },
  },
  sources: {
    launchpad: {
      permission: READ,
      listen(mount, name, forward) {
        if (!EVENTS.has(name)) throw refuse("unknown_event", `launchpad has no event ${name}, only: ${[...EVENTS.keys()].join(", ")}`);
        return mount.app.service.on(EVENTS.get(name), forward);
      },
    },
  },
};
