// The open project's protobuf schemas (GLOSSARY) over the service client,
// in the shape createProtoSchemaStore reads. Each call takes the link the
// store bound (client.bind()), so a connection switch supersedes it.
//
//   bind() -> link with live()
//   list(link) -> [summary]                 GET /proto/schema
//   read(name, link) -> detail              GET /proto/schema/{name}
//   remove(name, link) -> { name, change }  DELETE /proto/schema/{name}
//   add(body, link) -> detail + change      POST /proto/schema
//     body { name, files: [{ path, content }] } or { name, descriptor_set }
//   fetch(body, link) -> detail + change    POST /proto/schema/fetch
//     body { origin, name?, headers? }, each header "Name: value"
//   countByPath(link) -> [{ origin, path, count }]
//                                           GET /traffic/count/by-path
//
// countByPath counts the gRPC, gRPC-Web and Connect pairs by origin and
// method path, leaving out what the Ledger hides (`exclusion`,
// createLedgerExclusion in sourceExclusion.js), so it counts what the Ledger lists.

const entry = (name) => `/proto/schema/${encodeURIComponent(name)}`;

/** The request framings coverage counts: gRPC, gRPC-Web and Connect. */
export const GRPC_FRAMINGS = ["grpc", "grpc-web", "connect"];

/** The query that finds the pairs coverage counts. */
const GRPC_FRAMING_QUERY = GRPC_FRAMINGS.map((framing) => `request_framing = "${framing}"`).join(" OR ");

export function createProtoSchemaApi(client, { exclusion = null } = {}) {
  return {
    bind: () => client.bind(),
    list: async (link) => (await link.get("/proto/schema"))?.items ?? [],
    read: (name, link) => link.get(entry(name)),
    remove: (name, link) => link.del(entry(name)),
    add: (body, link) => link.post("/proto/schema", body),
    fetch: (body, link) => link.post("/proto/schema/fetch", body),
    async countByPath(link) {
      const query = { q: GRPC_FRAMING_QUERY };
      const hidden = await exclusion?.effective();
      if (hidden?.types.length) query.exclude = hidden.types;
      if (hidden?.sources.length) query.exclude_source = hidden.sources;
      return (await link.get("/traffic/count/by-path", query))?.items ?? [];
    },
  };
}
