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
// method path, leaving out the Ledger's content-type exclusion (`exclusion`,
// contentTypeExclusion.js), so it counts what the Ledger lists.

const entry = (name) => `/proto/schema/${encodeURIComponent(name)}`;

/** The request framings coverage counts: gRPC, gRPC-Web and Connect. */
export const GRPC_FRAMINGS = ["grpc", "grpc-web", "connect"];

/** The query that finds the pairs coverage counts. */
export const GRPC_FRAMING_QUERY = GRPC_FRAMINGS.map((framing) => `request_framing = "${framing}"`).join(" OR ");

export function createProtoSchemaApi(client, { exclusion = null } = {}) {
  return {
    bind: () => client.bind(),
    list: async (link = client) => (await link.get("/proto/schema"))?.items ?? [],
    read: (name, link = client) => link.get(entry(name)),
    remove: (name, link = client) => link.del(entry(name)),
    add: (body, link = client) => link.post("/proto/schema", body),
    fetch: (body, link = client) => link.post("/proto/schema/fetch", body),
    async countByPath(link = client) {
      const query = { q: GRPC_FRAMING_QUERY };
      const exclude = (await exclusion?.effective()) ?? [];
      if (exclude.length) query.exclude = exclude;
      return (await link.get("/traffic/count/by-path", query))?.items ?? [];
    },
  };
}
