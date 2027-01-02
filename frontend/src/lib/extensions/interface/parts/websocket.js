// Stored WebSocket connections and messages, and live WebSocket events.
// Marasi's Lua API names the methods, arguments and results (`marasi rig api websocket`).
import { fields, id, oneOf, string, whole } from "../arguments.js";
import { refuse } from "../refusal.js";
import { send } from "../request.js";
import { toWebSocketConnection, toWebSocketMessage, toWebSocketMessageEvent } from "../shapes.js";
import { queryOf } from "./traffic.js";

const READ = "traffic:read";

const MAX_PAYLOAD_PREFIX = 0x7fffffff;
const LIST = { cursor: id, limit: whole(1, 500) };
const MESSAGES = {
  query: string,
  q: string,
  direction: oneOf("client", "server"),
  cursor: id,
  limit: whole(1, 500),
  payload_prefix: whole(0, MAX_PAYLOAD_PREFIX),
};

const connectionPath = (connection) => `/websocket/${id(connection, "connection_id")}`;

// What `websocket.on` can listen to, mapped to Marasi's SSE event names.
const EVENTS = new Map([
  ["message", "websocket.message"],
  ["opened", "websocket.opened"],
  ["closed", "websocket.closed"],
]);

export const websocket = {
  operations: {
    "websocket.list": {
      permission: READ,
      async run(mount, options) {
        const { items, next_cursor } = await send(mount, "GET", "/websocket", { query: fields(options, LIST) });
        return { items: items.map(toWebSocketConnection), next_cursor };
      },
    },
    "websocket.get": {
      permission: READ,
      run: async (mount, connection) => toWebSocketConnection(await send(mount, "GET", connectionPath(connection))),
    },
    "websocket.get_by_request": {
      permission: READ,
      run: async (mount, request) => toWebSocketConnection(await send(mount, "GET", `/traffic/${id(request, "request_id")}/websocket`)),
    },
    "websocket.messages": {
      permission: READ,
      async run(mount, connection, options) {
        const path = `${connectionPath(connection)}/message`;
        const { items, next_cursor, index } = await send(mount, "GET", path, { query: queryOf(options, MESSAGES) });
        return { items: items.map(toWebSocketMessage), next_cursor, index };
      },
    },
    "websocket.message": {
      permission: READ,
      run: async (mount, connection, message) => {
        const path = `${connectionPath(connection)}/message/${id(message, "message_id")}`;
        return toWebSocketMessage(await send(mount, "GET", path));
      },
    },
  },
  sources: {
    websocket: {
      permission: READ,
      listen(mount, name, forward) {
        if (!EVENTS.has(name)) throw refuse("unknown_event", `websocket has no event ${name}, only: ${[...EVENTS.keys()].join(", ")}`);
        if (name === "message") return mount.app.service.on("websocket.message", (data) => forward(toWebSocketMessageEvent(data)));
        return mount.app.service.on(EVENTS.get(name), forward);
      },
    },
  },
};
