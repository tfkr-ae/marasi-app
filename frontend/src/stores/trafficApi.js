// Traffic over the service client: the shapes the API gives (snake_case,
// base64 bodies) mapped to the ones the Ledger, sitemap and their
// components read (PascalCase, as the Go bindings gave them), and the
// reads every traffic view shares: a page of traffic and a count, each
// minus the project's exclusions ({ types, sources }).

import { decodeBase64Bytes, decodeBase64Text, decodeUtf8 } from "../lib/service/bytes.js";
import { serviceError } from "../lib/service/errors.js";

/** The service's largest GET /traffic page. */
export const SERVICE_PAGE_ROWS = 500;

/** A route snapshot ({name}), or null. */
export function toRoute(route) {
  return route ? { Name: route.name ?? "" } : null;
}

/**
 * A pair's index_cut as { Request, Response }: true when search reads only
 * the first 256 KB of that body's text (marasi f8b1f94). Both false for a
 * pair not indexed yet, and from an older Marasi, which sends none.
 */
export function toIndexCut(cut) {
  return { Request: cut?.request_body === true, Response: cut?.response_body === true };
}

/** A TrafficSummary as a Ledger row. */
export function toRow(item) {
  return {
    ID: item.id,
    Number: item.number,
    Scheme: item.scheme,
    Method: item.method,
    Host: item.host,
    Path: item.path,
    Status: item.status,
    StatusCode: item.status_code,
    ContentType: item.content_type,
    Length: item.length,
    Metadata: item.metadata ?? {},
    RequestedAt: item.requested_at,
    RespondedAt: item.responded_at ?? null,
    Highlight: item.highlight ?? null,
    Route: toRoute(item.upstream_proxy),
    ClientProtocol: item.client_protocol ?? "",
    OriginProtocol: item.origin_protocol ?? "",
    // The grpc-status a gRPC call's response ended with; null for any other pair.
    GrpcStatus: item.grpc_status ?? null,
    // The streamed state (GLOSSARY Streamed pair): null for an ordinary
    // pair, and from a Marasi before 3cf721d, which sends none.
    Streamed: item.streamed ?? null,
    IndexCut: toIndexCut(item.index_cut),
    // The sources the query's text terms matched (request_body,
    // websocket_message, …): [] in the live view, for a query without
    // text terms, and from a Marasi before 5da6c4f.
    MatchedIn: item.matched_in ?? [],
  };
}

/** A traffic.request event as the stores' live request. */
export function toRequestEvent(data) {
  return {
    ID: data.id,
    Number: data.number,
    Scheme: data.scheme,
    Method: data.method,
    Host: data.host,
    Path: data.path,
    Metadata: data.metadata ?? {},
    RequestedAt: data.requested_at,
    SitemapNode: data.sitemap_node,
    ClientProtocol: data.client_protocol ?? "",
    OriginProtocol: data.origin_protocol ?? "",
    // The highlight an extension's request hook set, if any.
    Highlight: data.highlight ?? null,
  };
}

/** A traffic.response event as the stores' live response (no body). */
export function toResponseEvent(data) {
  return {
    ID: data.id,
    Status: data.status,
    StatusCode: data.status_code,
    ContentType: data.content_type,
    Length: data.length,
    Metadata: data.metadata ?? {},
    RespondedAt: data.responded_at,
    Route: toRoute(data.upstream_proxy),
    // Left out when the pair never reached the origin, so the request
    // event's origin protocol stands when the two merge.
    ...(data.origin_protocol ? { OriginProtocol: data.origin_protocol } : {}),
    // Only a streamed pair's response carries its streamed state; any
    // other leaves the row's.
    ...(data.streamed ? { Streamed: data.streamed } : {}),
    // The grpc-status a gRPC or gRPC-Web call ended with; left out for any
    // other pair, so the row's stands.
    ...(data.grpc_status != null ? { GrpcStatus: data.grpc_status } : {}),
    // Only an extension's response hook sends a highlight, null when it
    // cleared it; left out, the row's stands.
    ...(data.highlight !== undefined ? { Highlight: data.highlight } : {}),
  };
}

/** The events that carry a streamed pair's streamed state. */
export const STREAMED_PAIR_EVENTS = ["streamed_pair.started", "streamed_pair.updated", "streamed_pair.ended"];

/**
 * A streamed_pair.started, .updated or .ended event as the patch the
 * stores apply: the pair's id and its streamed state, which replaces the
 * row's.
 */
export function toStreamedEvent(data) {
  return { ID: data.pair_id, Streamed: data.streamed ?? null };
}

/**
 * The GET /traffic/{id} query for a reader that shows only number, method,
 * host, path and status; raw request and response bodies then read as "" in
 * toDetails. Full reads pass no query parameters.
 */
export const NO_BODIES = Object.freeze({ raw: false });

/**
 * GET /traffic/{id} as the full pair the drawer reads, its raw bodies as text.
 */
export function toDetails(pair) {
  const route = toRoute(pair.upstream_proxy);
  const request = pair.request ?? {};
  const response = pair.response ?? {};
  const responseRawBytes = decodeBase64Bytes(response.raw);
  return {
    Request: {
      ID: pair.id,
      Number: pair.number,
      Scheme: request.scheme,
      Method: request.method,
      Host: request.host,
      Path: request.path,
      Raw: decodeBase64Text(request.raw),
      RequestedAt: request.requested_at,
    },
    Response: {
      ID: pair.id,
      Status: response.status,
      StatusCode: response.status_code,
      ContentType: response.content_type,
      Length: response.length,
      Raw: decodeUtf8(responseRawBytes),
      RawBytes: responseRawBytes,
      RespondedAt: response.responded_at ?? null,
      Route: route,
    },
    Metadata: pair.metadata ?? {},
    Note: pair.note ?? "",
    Highlight: pair.highlight ?? null,
    Route: route,
    ClientProtocol: pair.client_protocol ?? "",
    OriginProtocol: pair.origin_protocol ?? "",
    // The streamed state (GLOSSARY Streamed pair), as on rows (toRow).
    Streamed: pair.streamed ?? null,
    IndexCut: toIndexCut(pair.index_cut),
  };
}

/**
 * An invalid_query refusal as the stores read query errors, as data:
 * { Message, Position } (Position 0 when the fault isn't in the text).
 * null for any other error.
 */
export function queryErrorOf(err) {
  if (err?.code !== "invalid_query") return null;
  return { Message: err.body?.message ?? String(err), Position: err.body?.position ?? 0 };
}

/** A 404 not_found refusal as null; any other error still rejects. */
export async function orNull(promise) {
  try {
    return await promise;
  } catch (err) {
    if (err?.code === "not_found") return null;
    throw err;
  }
}

/** The most pair IDs one POST /traffic/read request accepts. */
const MAX_TRAFFIC_READ_IDS = 64;

// Clients whose current Marasi connection answered 404 or 405 to
// POST /traffic/read. Stores client.bind() when available so switching
// connections (client.use()) invalidates the cache automatically.
const trafficReadUnsupported = new WeakMap();

const isTrafficReadFallbackError = (err) => err?.status === 404 || err?.status === 405;

function isTrafficReadUnsupported(client) {
  const mark = trafficReadUnsupported.get(client);
  if (!mark) return false;
  if (mark === true) return true;
  if (mark.live()) return true;
  trafficReadUnsupported.delete(client);
  return false;
}

function markTrafficReadUnsupported(client) {
  trafficReadUnsupported.set(client, client.bind?.() ?? true);
}

/**
 * Reads one pair via POST /traffic/read (a fixed URL so remote browsers share
 * one cached CORS preflight across all pair UUIDs). Returns null when missing.
 * Falls back once per connection to GET /traffic/{id} on older Marasi builds
 * that answer 404 or 405.
 */
export async function readPair(client, id, { raw = true, signal, link } = {}) {
  const from = link ?? client;
  const options = signal ? { signal } : undefined;
  if (typeof from.post === "function" && !isTrafficReadUnsupported(client)) {
    try {
      const body = raw ? { ids: [id] } : { ids: [id], raw: false };
      const res = await from.post("/traffic/read", body, undefined, options);
      return res?.items?.[0] ?? null;
    } catch (err) {
      if (!isTrafficReadFallbackError(err)) throw err;
      markTrafficReadUnsupported(client);
    }
  }
  return orNull(from.get(`/traffic/${id}`, raw ? undefined : NO_BODIES, options));
}

/**
 * Reads several pairs via POST /traffic/read in chunks of at most 64 ids,
 * returning found pairs in request order (missing ids omitted). Falls back
 * once per connection to GET /traffic/{id} on older Marasi builds.
 */
export async function readPairs(client, ids, { raw = true, signal, link } = {}) {
  if (!ids?.length) return [];
  const from = link ?? client;
  const options = signal ? { signal } : undefined;
  if (typeof from.post === "function" && !isTrafficReadUnsupported(client)) {
    const items = [];
    let supported = true;
    for (let i = 0; i < ids.length; i += MAX_TRAFFIC_READ_IDS) {
      const chunk = ids.slice(i, i + MAX_TRAFFIC_READ_IDS);
      const body = raw ? { ids: chunk } : { ids: chunk, raw: false };
      try {
        const res = await from.post("/traffic/read", body, undefined, options);
        if (res?.items?.length) items.push(...res.items);
      } catch (err) {
        if (!isTrafficReadFallbackError(err)) throw err;
        markTrafficReadUnsupported(client);
        supported = false;
        break;
      }
    }
    if (supported) return items;
  }
  const results = await Promise.all(
    ids.map((id) => orNull(from.get(`/traffic/${id}`, raw ? undefined : NO_BODIES, options))),
  );
  return results.filter(Boolean);
}

/**
 * Reads one pair's metadata via POST /traffic/read (raw: false), falling back
 * once per connection to GET /traffic/{id}/metadata on older Marasi builds.
 * Rejects with not_found when the pair is missing.
 */
export async function readPairMetadata(client, id, { signal, link } = {}) {
  const from = link ?? client;
  const options = signal ? { signal } : undefined;
  if (typeof from.post === "function" && !isTrafficReadUnsupported(client)) {
    let res;
    let supported = true;
    try {
      res = await from.post("/traffic/read", { ids: [id], raw: false }, undefined, options);
    } catch (err) {
      if (!isTrafficReadFallbackError(err)) throw err;
      markTrafficReadUnsupported(client);
      supported = false;
    }
    if (supported) {
      const pair = res?.items?.[0];
      if (!pair) throw serviceError({ method: "GET", path: `/traffic/${id}/metadata`, status: 404, body: { error: "not_found" } });
      return pair.metadata ?? {};
    }
  }
  return from.get(`/traffic/${id}/metadata`, undefined, options);
}

// The query parameters shared by traffic reads; empty values are left out.
function trafficQuery({ query, exclusion, asOf }) {
  const params = {};
  if (query) params.q = query;
  if (exclusion?.types?.length) params.exclude = exclusion.types;
  if (exclusion?.sources?.length) params.exclude_source = exclusion.sources;
  if (asOf) params.as_of = asOf;
  return params;
}

function emptyPage(queryError = null) {
  return { Items: [], NextCursor: null, PrevCursor: null, AsOf: "", IndexComplete: true, QueryError: queryError };
}

/**
 * Reads one page of traffic:
 * `{ Query, OrderBy, Cursor, Direction, AsOf, Limit }` →
 * `{ Items (display order), NextCursor, PrevCursor, AsOf, IndexComplete,
 * QueryError }`. `exclusion` is what to leave out, `{ types, sources }`: content
 * types and sources (GLOSSARY Source); null for nothing.
 * A limit past the service's page is read in several pages, each after the
 * last under the first one's as_of.
 */
export async function readTraffic(client, request, exclusion, { signal } = {}) {
  const backward = request.Direction === "backward";
  let left = request.Limit > 0 ? request.Limit : SERVICE_PAGE_ROWS;
  let cursor = request.Cursor || "";
  let asOf = request.AsOf || "";
  const pages = [];
  try {
    for (;;) {
      const limit = Math.min(left, SERVICE_PAGE_ROWS);
      const params = trafficQuery({ query: request.Query, exclusion, asOf });
      if (request.OrderBy) params.order_by = request.OrderBy;
      if (cursor) params.cursor = cursor;
      params.direction = backward ? "backward" : "forward";
      params.limit = limit;
      const page = await client.get("/traffic", params, { signal });
      // The service lists a page in reverse display order.
      const items = [...(page.items ?? [])].reverse().map(toRow);
      pages.push({ items, next: page.next_cursor ?? null, prev: page.prev_cursor ?? null, asOf: page.as_of ?? "", index: page.index?.complete ?? true });
      asOf = asOf || page.as_of || "";
      left -= items.length;
      const onward = backward ? page.prev_cursor : page.next_cursor;
      if (left <= 0 || !onward || items.length < limit) break;
      cursor = onward;
    }
  } catch (err) {
    const queryError = queryErrorOf(err);
    if (queryError) return emptyPage(queryError);
    throw err;
  }
  // Backward pages arrive from the bottom up.
  const ordered = backward ? [...pages].reverse() : pages;
  return {
    Items: ordered.flatMap((page) => page.items),
    NextCursor: ordered.at(-1).next,
    PrevCursor: ordered[0].prev,
    AsOf: pages[0].asOf,
    IndexComplete: pages.every((page) => page.index),
    QueryError: null,
  };
}

/**
 * Counts traffic:
 * `{ Count, Capped, IndexComplete, QueryError, MatchedIn }`. `after` counts
 * only pairs captured after that id, `asOf` only those up to it.
 * `matchedIn` lists groups of matched_in sources (marasi aa578d5): Marasi
 * also counts the pairs that matched in each group, once per pair, and
 * `MatchedIn` holds them in the same order as `[{ Count, Capped }]`. It is
 * null when none were asked for, when the query has no positive text term,
 * and from an older Marasi, which ignores the parameter.
 */
export async function countTraffic(client, { query, after, asOf, matchedIn = [] }, exclusion, { signal } = {}) {
  const params = trafficQuery({ query, exclusion, asOf });
  if (after) params.after = after;
  if (matchedIn.length) params.matched_in = matchedIn.map((group) => group.join(","));
  try {
    const counted = await client.get("/traffic/count", params, { signal });
    return {
      Count: counted.count,
      Capped: counted.capped,
      IndexComplete: counted.index?.complete ?? true,
      QueryError: null,
      MatchedIn: Array.isArray(counted.matched_in)
        ? counted.matched_in.map((group) => ({ Count: group.count, Capped: Boolean(group.capped) }))
        : null,
    };
  } catch (err) {
    const queryError = queryErrorOf(err);
    if (queryError) return { Count: 0, Capped: false, IndexComplete: true, QueryError: queryError, MatchedIn: null };
    throw err;
  }
}
