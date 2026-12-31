// The WebSocket modal's api over the service client. Its keys keep the Go
// binding names createWebSocketStore was written against; each maps the
// API's snake_case shapes to the PascalCase ones the store and the modal
// read. The modal knows a connection by its upgrade request's id; the
// service by the connection's own id, which GET /traffic/{id}/websocket
// gives. The mappers for stream events live here too.
import { encodeBase64Text } from "../lib/service/bytes.js";
import { WEBSOCKET_PAYLOAD_PREFIX } from "../lib/service/client.js";
import { encodeInjectPayload } from "../lib/websocket/payload.js";
import { readMatches } from "../lib/messages/messageSearch.js";

// The most messages a page of GET /websocket/{id}/message holds.
const MESSAGE_PAGE = 500;
export { WEBSOCKET_PAYLOAD_PREFIX };

/** A connection, from GET /traffic/{id}/websocket or websocket.opened/closed. */
export function toConnection(c) {
  return {
    ID: c.id,
    RequestID: c.request_id,
    State: c.state,
    Transport: c.transport,
    Host: c.host,
    Path: c.path,
    CloseCode: c.close_code,
    CloseReason: c.close_reason,
    Deflate: c.deflate
      ? {
          ServerNoContextTakeover: c.deflate.server_no_context_takeover,
          ClientNoContextTakeover: c.deflate.client_no_context_takeover,
          ServerMaxWindowBits: c.deflate.server_max_window_bits,
          ClientMaxWindowBits: c.deflate.client_max_window_bits,
        }
      : null,
    RemovedExtensions: c.removed_extensions ?? [],
    MessageCount: typeof c.message_count === "number" ? c.message_count : null,
  };
}

/** A message, from GET /websocket/{id}/message or websocket.message. */
export function toMessage(m) {
  return {
    ID: m.id,
    ConnectionID: m.connection_id ?? "",
    RequestID: m.request_id,
    Direction: m.direction,
    Opcode: m.opcode,
    FrameCount: m.frame_count,
    Compressed: m.compressed,
    Payload: m.payload ?? "",
    PayloadSize: typeof m.payload_size === "number" ? m.payload_size : null,
    PayloadTruncated: Boolean(m.payload_truncated),
    IsBinary: m.is_binary,
    CreatedAt: m.created_at,
    Metadata: m.metadata ?? {},
  };
}

/** websocket.progress. */
export const toProgress = (p) => ({
  MessageID: p.message_id,
  RequestID: p.request_id,
  Direction: p.direction,
  Opcode: p.opcode,
  Bytes: p.bytes,
  Frames: p.frames,
});

/**
 * A held WebSocket Checkpoint item as a message of the modal's Checkpoint
 * tab, which orders them by CreatedAt: the time it was held.
 */
export const toHeldMessage = (item) => ({
  ID: item.id,
  RequestID: item.request_id,
  Direction: item.direction,
  Opcode: item.opcode,
  FrameCount: item.frame_count,
  Compressed: item.compressed,
  Payload: item.payload ?? "",
  CreatedAt: item.intercepted_at,
  Metadata: item.metadata ?? {},
});

// A 404 for the connection of an upgrade means none is stored yet.
const isHTTP404 = (err) => err?.status === 404;

export function createWebSocketApi(client) {
  // The stored connection of the upgrade, or null while none is stored:
  // the record lands just after the upgrade. `link` is a client.bind() when
  // a write follows the lookup.
  async function connectionOf(requestId, link = client) {
    try {
      return await link.get(`/traffic/${requestId}/websocket`);
    } catch (err) {
      if (isHTTP404(err)) return null;
      throw err;
    }
  }

  async function connectionIdOf(requestId, link = client) {
    const conn = await connectionOf(requestId, link);
    if (!conn) throw new Error("The WebSocket connection isn't stored yet.");
    return conn.id;
  }

  const flags = () => client.get("/checkpoint");

  return {
    bind: () => client.bind?.() ?? null,
    // One page of a connection's messages, the newest without a `cursor`:
    // { items, cursor }, items oldest first, cursor null after the oldest.
    async GetWebSocketMessagesPage(connectionId, cursor, link = client) {
      const page = await link.get(`/websocket/${connectionId}/message`, {
        limit: MESSAGE_PAGE,
        payload_prefix: WEBSOCKET_PAYLOAD_PREFIX,
        cursor: cursor ?? undefined,
      });
      // Newest first from the service; oldest first for the modal.
      return { items: (page.items ?? []).reverse().map(toMessage), cursor: page.next_cursor ?? null };
    },
    // One stored message in full (complete payload and metadata).
    async GetWebSocketMessage(connectionId, id, link = client) {
      return toMessage(await link.get(`/websocket/${connectionId}/message/${id}`));
    },
    // The connection's messages that match AIP-160 query `q`, oldest first,
    // up to the search cap; none while no connection is stored.
    async SearchWebSocketMessages(requestId, q) {
      const link = client.bind?.() ?? client;
      const conn = await connectionOf(requestId, link);
      if (!conn) return { items: [], complete: true, capped: false };
      const found = await readMatches((cursor) =>
        link.get(`/websocket/${conn.id}/message`, {
          limit: MESSAGE_PAGE,
          payload_prefix: WEBSOCKET_PAYLOAD_PREFIX,
          q,
          ...(cursor ? { cursor } : {}),
        }),
      );
      return { ...found, items: found.items.reverse().map(toMessage) };
    },
    GetWebSocketConnection: async (requestId, link = client) => {
      const conn = await connectionOf(requestId, link);
      return conn ? toConnection(conn) : null;
    },
    // By the connection's own id, for a held message whose upgrade has no
    // stored connection yet.
    GetWebSocketConnectionByID: async (connectionId) => {
      try {
        return toConnection(await client.get(`/websocket/${connectionId}`));
      } catch (err) {
        if (isHTTP404(err)) return null;
        throw err;
      }
    },
    GetWSInterceptFlag: async () => (await flags()).websocket_intercept === true,
    // The flag is turned over on the connection it was read from.
    async ToggleWSIntercept() {
      const link = client.bind?.() ?? client;
      const { websocket_intercept: on } = await link.get("/checkpoint");
      const list = await link.post("/checkpoint/websocket-intercept", { websocket_intercept: !on });
      return list.websocket_intercept === true;
    },
    // The connection's oldest held message, or null.
    async GetWSIntercepted(requestId) {
      const { items = [] } = await client.get("/checkpoint", { kind: "websocket" });
      const held = items.find((item) => item.request_id === requestId);
      return held ? toHeldMessage(held) : null;
    },
    // Without a `payload` (null) the message goes on as it was held.
    ForwardWSIntercepted: (id, opcode, payload) =>
      client.post(`/checkpoint/${id}/forward`, payload == null ? {} : { payload: encodeBase64Text(payload), opcode }),
    DropWSIntercepted: (id) => client.post(`/checkpoint/${id}/drop`, {}),
    // Inject and close look the connection up, then write: both requests
    // go through one binding, so a switch in between sends nothing to the
    // next connection.
    async InjectWebSocketMessage(requestId, direction, opcode, payload, neverCompress, options = {}) {
      const encoded = encodeInjectPayload(opcode, payload, options);
      const link = client.bind?.() ?? client;
      const id = await connectionIdOf(requestId, link);
      return toMessage(
        await link.post(`/websocket/${id}/inject`, {
          direction,
          opcode,
          payload: encoded,
          compress: neverCompress ? "never" : "auto",
        }),
      );
    },
    async CloseWebSocket(requestId, code, reason) {
      const link = client.bind?.() ?? client;
      const id = await connectionIdOf(requestId, link);
      return toConnection(await link.post(`/websocket/${id}/close`, { code, reason }));
    },
  };
}
