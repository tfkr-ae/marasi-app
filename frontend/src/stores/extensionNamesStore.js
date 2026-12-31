// The names of the project's extensions, for what names one by its id: the
// owner of a scope rule and the source of a Service log line.
import { service } from "../lib/service/index.js";
import { loadSignals } from "../lib/openProgress.js";
import { createExtensionNames } from "./createExtensionNames.js";
import { projectData } from "./projectData.js";

/** id -> name, a Map. */
export const extensionNames = createExtensionNames(service);

projectData.register("extensions", {
  signal: loadSignals.extensions,
  clear: extensionNames.clear,
  hydrate: (bootstrap) => extensionNames.hydrate(bootstrap.rigs),
  load: extensionNames.load,
});

service.on("rig.added", extensionNames.onChanged);
service.on("rig.updated", extensionNames.onChanged);
