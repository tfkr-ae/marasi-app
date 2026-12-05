// The open project's protobuf schemas (GLOSSARY) over the service client,
// in the shape createProtoSchemaStore reads. Each call takes the link the
// store bound (client.bind()), so a connection switch supersedes it.
//
//   bind() -> link with live()
//   list(link) -> [summary]                 GET /proto/schema
//   read(name, link) -> detail              GET /proto/schema/{name}
//   remove(name, link) -> { name, change }  DELETE /proto/schema/{name}

const entry = (name) => `/proto/schema/${encodeURIComponent(name)}`;

export function createProtoSchemaApi(client) {
  return {
    bind: () => client.bind(),
    list: async (link = client) => (await link.get("/proto/schema"))?.items ?? [],
    read: (name, link = client) => link.get(entry(name)),
    remove: (name, link = client) => link.del(entry(name)),
  };
}
