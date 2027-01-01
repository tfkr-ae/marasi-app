// The project's hosts-style waypoints. Marasi's Lua API names the methods,
// arguments and results (`marasi rig api waypoints`).
import { filled, string } from "../arguments.js";
import { send } from "../request.js";
import { resolveWaypointTarget } from "../../../waypoints/endpoint.js";

const READ = "waypoints:read";
const WRITE = "waypoints:write";

const toResult = (res) => ({
  items: Array.isArray(res?.items) ? res.items : [],
  text: typeof res?.text === "string" ? res.text : "",
});

const read = (mount) => send(mount, "GET", "/waypoint");

export const waypoints = {
  operations: {
    "waypoints.list": { permission: READ, run: async (mount) => toResult(await read(mount)).items },
    "waypoints.text": { permission: READ, run: async (mount) => toResult(await read(mount)).text },
    "waypoints.resolve": {
      permission: READ,
      async run(mount, target) {
        const host = string(target, "target");
        const { items } = toResult(await read(mount));
        return resolveWaypointTarget(items, host);
      },
    },
    "waypoints.add": {
      permission: WRITE,
      async run(mount, hostname, override) {
        const body = { hostname: filled(hostname, "hostname"), override: filled(override, "override") };
        return toResult(await send(mount, "POST", "/waypoint", { body }));
      },
    },
    "waypoints.update": {
      permission: WRITE,
      async run(mount, hostname, override) {
        const body = { hostname: filled(hostname, "hostname"), override: filled(override, "override") };
        return toResult(await send(mount, "POST", "/waypoint/update", { body }));
      },
    },
    "waypoints.remove": {
      permission: WRITE,
      async run(mount, hostname) {
        const body = { hostname: filled(hostname, "hostname") };
        return toResult(await send(mount, "DELETE", "/waypoint", { body }));
      },
    },
    "waypoints.set_text": {
      permission: WRITE,
      async run(mount, text) {
        const body = { text: string(text, "text") };
        return toResult(await send(mount, "PUT", "/waypoint/text", { body }));
      },
    },
  },
};
