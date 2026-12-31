// Checkpoint's api over the service client: the /checkpoint routes, mapped
// to the shape createCheckpointStore keeps (PascalCase, as the Wails
// bindings gave it). The mappers for stream events live here too, so one
// file knows the API's shapes.
import { isCheckpointGone } from "../lib/checkpointHeld.js";
import { httpParseError } from "../lib/checkpoint/httpParse.js";
import { encodeBase64Text } from "../lib/service/bytes.js";
import { isSuperseded } from "../lib/service/errors.js";

/** A held item, from GET /checkpoint. */
export function toCheckpointItem(item) {
  const common = { ID: item.id, Type: item.type, InterceptedAt: item.intercepted_at };
  // A stream message or trailer block belongs to a streamed pair.
  const stream = {
    PairID: item.pair_id,
    Direction: item.direction,
    Framing: item.framing,
    Metadata: item.metadata ?? {},
  };
  if (item.type === "stream") {
    return {
      ...common,
      ...stream,
      Payload: item.payload ?? "",
      Text: item.text ?? null,
      Flags: item.flags ?? null,
      Compressed: item.compressed === true,
    };
  }
  if (item.type === "trailer") return { ...common, ...stream, Raw: item.raw ?? "" };
  if (item.type !== "websocket") return { ...common, Raw: item.raw ?? "" };
  return {
    ...common,
    Payload: item.payload ?? "",
    Opcode: item.opcode,
    Direction: item.direction,
    ConnectionID: item.connection_id,
    RequestID: item.request_id,
    FrameCount: item.frame_count,
    Compressed: item.compressed,
    Metadata: item.metadata ?? {},
  };
}

const BODY_FIELDS = { request: "raw", response: "raw", trailer: "raw", websocket: "payload", stream: "payload" };

/**
 * checkpoint.held as the store's onEvents takes it: { held }, or {} when the
 * event doesn't carry the whole item, as GET /checkpoint lists it.
 */
export function toHeldEvent(event) {
  const whole = event?.id && event.intercepted_at && event[BODY_FIELDS[event.type]] !== undefined;
  return whole ? { held: toCheckpointItem(event) } : {};
}

/** checkpoint.forwarded or checkpoint.dropped as onEvents takes it, {} when it doesn't say which hold left. */
export const toLeftEvent = (event) => (event?.id && event.type ? { left: toSettled(event) } : {});

/** checkpoint.forwarded or checkpoint.dropped. */
export const toSettled = (event) => ({
  ID: event.id,
  Type: event.type,
  RequestID: event.request_id ?? null,
  Reason: event.reason,
});

/**
 * checkpoint.updated: the flags it carries. A flag the event leaves out (an
 * older service sends no stream_intercept) is undefined.
 */
export const toCheckpointFlags = (event) => ({
  intercept: event?.intercept,
  streamIntercept: event?.stream_intercept,
});

// The forward body: `raw` for an HTTP item or a trailer block, `payload`
// for a WebSocket message, `text` for a stream message edited as its text
// form and `payload` for one edited as its bytes (never both), nothing for
// an unedited item. Marasi refuses an empty body. `kind` is the item's
// { Type, TextForm }.
function forwardBody({ Type: type, TextForm: textForm } = {}, body, interceptResponse) {
  const out = {};
  if (body && type === "stream" && textForm) out.text = body;
  else if (body) out[type === "websocket" || type === "stream" ? "payload" : "raw"] = encodeBase64Text(body);
  if (interceptResponse && type === "request") out.intercept_response = true;
  return out;
}

const counts = (result) => ({ Done: result?.done ?? 0, Gone: result?.gone ?? 0, Failed: result?.failed ?? 0 });

export function createCheckpointApi(client) {
  const read = () => client.get("/checkpoint");
  // `kind` is the item's { Type, TextForm }.
  const forward = (id, body, interceptResponse, kind, link = client) =>
    link.post(`/checkpoint/${id}/forward`, forwardBody(kind, body, interceptResponse));
  // Turns the list's boolean `field` over through `path`.
  async function toggleFlag(field, path) {
    const link = client.bind?.() ?? client;
    const current = (await link.get("/checkpoint"))[field] === true;
    return (await link.post(path, { [field]: !current }))[field] === true;
  }

  return {
    getItems: async () => ((await read()).items ?? []).map(toCheckpointItem),
    // Why an edit of a held `type` item of `protocol` ("http/1.1" or "h2")
    // won't forward, checked in the frontend as Marasi reads it.
    checkParse: (text, type, protocol) => httpParseError(text, type, protocol),
    forward,
    drop: (id) => client.post(`/checkpoint/${id}/drop`, {}),
    // The bulk route forwards the bytes as held, so each edited item goes
    // on its own; an item gone by then counts as gone, any other refusal as
    // failed (it stays held). The calls are bound to the connection the
    // first went to: once the app leaves it, the rest go nowhere.
    async forwardMany(items) {
      const link = client.bind?.() ?? client;
      const total = { Done: 0, Gone: 0, Failed: 0 };
      for (const item of items.filter((i) => i.Body)) {
        try {
          await forward(item.ID, item.Body, false, item, link);
          total.Done++;
        } catch (err) {
          if (isSuperseded(err)) return total;
          if (isCheckpointGone(err)) total.Gone++;
          else {
            console.error(`Forwarding Checkpoint item ${item.ID} failed:`, err);
            total.Failed++;
          }
        }
      }
      const ids = items.filter((i) => !i.Body).map((i) => i.ID);
      if (ids.length) {
        let result;
        try {
          result = counts(await link.post("/checkpoint/forward", { ids }));
        } catch (err) {
          if (isSuperseded(err)) return total;
          throw err;
        }
        for (const key of Object.keys(total)) total[key] += result[key];
      }
      return total;
    },
    dropMany: async (ids) => counts(await client.post("/checkpoint/drop", { ids })),
    // Intercept all and Stream intercept, from one read of the list.
    async getFlags() {
      const list = await read();
      return { intercept: list.intercept === true, streamIntercept: list.stream_intercept === true };
    },
    // A flag is turned over on the connection it was read from.
    toggleIntercept: () => toggleFlag("intercept", "/checkpoint/intercept"),
    toggleStreamIntercept: () => toggleFlag("stream_intercept", "/checkpoint/stream-intercept"),
  };
}
