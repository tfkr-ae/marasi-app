// The app's protobuf schema store over the service client. The logic lives
// in createProtoSchemaStore.js and the API shapes in protoSchemaApi.js; this
// file binds them to the app's client and follows proto.schema.changed.
import { service } from "../lib/service/index.js";
import { createProtoSchemaApi } from "./protoSchemaApi.js";
import { createProtoSchemaStore } from "./createProtoSchemaStore.js";
import { projectData } from "./projectData.js";
import { contentTypeExclusion } from "./ledgerStore.js";

export { ADD_KEY, addedText, callType, SOURCE_LABELS } from "./createProtoSchemaStore.js";

export const protoSchemaStore = createProtoSchemaStore(
  createProtoSchemaApi(service, { exclusion: contentTypeExclusion }),
);

service.on("proto.schema.changed", (data) => protoSchemaStore.onSchemaChanged(data));
// A gRPC stream starting re-reads the coverage counts (debounced).
service.on("streamed_pair.started", (data) => protoSchemaStore.onStreamStarted(data));

// A project switch forgets the last project's schemas, and the section reads
// them again when Settings shows it; a stream reset reads a shown list again.
projectData.register("protoSchemas", {
  clear: protoSchemaStore.clear,
  load: () => {},
  resync: protoSchemaStore.refresh,
});
