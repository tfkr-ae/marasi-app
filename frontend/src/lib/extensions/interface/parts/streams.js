// Stored stream messages of streamed pairs (gRPC, gRPC-Web, Connect, SSE, NDJSON),
// and live stream_message events. Marasi's Lua API names the methods, arguments
// and results (`marasi rig api streams`).
import { fields, id, oneOf, string, whole } from "../arguments.js";
import { refuse } from "../refusal.js";
import { send } from "../request.js";
import { toStreamMessage, toStreamMessageEvent } from "../shapes.js";
import { queryOf } from "./traffic.js";

const READ = "traffic:read";

const MESSAGES = {
  query: string,
  q: string,
  direction: oneOf("request", "response"),
  cursor: id,
  limit: whole(1, 500),
};
const MESSAGE = {
  form: oneOf("named", "protoscope"),
};

const pairPath = (pair) => `/stream/${id(pair, "pair_id")}/message`;

const EVENTS = new Map([["message", "stream_message"]]);

export const streams = {
  operations: {
    "streams.messages": {
      permission: READ,
      async run(mount, pair, options) {
        const path = pairPath(pair);
        const { items, next_cursor, index } = await send(mount, "GET", path, { query: queryOf(options, MESSAGES) });
        return { items: items.map(toStreamMessage), next_cursor, index };
      },
    },
    "streams.message": {
      permission: READ,
      async run(mount, pair, message, options) {
        const path = `${pairPath(pair)}/${id(message, "message_id")}`;
        return toStreamMessage(await send(mount, "GET", path, { query: fields(options, MESSAGE) }));
      },
    },
  },
  sources: {
    streams: {
      permission: READ,
      listen(mount, name, forward) {
        if (!EVENTS.has(name)) throw refuse("unknown_event", `streams has no event ${name}, only: ${[...EVENTS.keys()].join(", ")}`);
        return mount.app.service.on(EVENTS.get(name), (data) => forward(toStreamMessageEvent(data)));
      },
    },
  },
};
