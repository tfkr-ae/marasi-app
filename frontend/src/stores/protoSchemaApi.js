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

const entry = (name) => `/proto/schema/${encodeURIComponent(name)}`;

export function createProtoSchemaApi(client) {
  return {
    bind: () => client.bind(),
    list: async (link = client) => (await link.get("/proto/schema"))?.items ?? [],
    read: (name, link = client) => link.get(entry(name)),
    remove: (name, link = client) => link.del(entry(name)),
    add: (body, link = client) => link.post("/proto/schema", body),
    fetch: (body, link = client) => link.post("/proto/schema/fetch", body),
  };
}
