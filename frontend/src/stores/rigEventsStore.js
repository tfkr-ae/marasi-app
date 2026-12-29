// App-wide live `rig.event` ring buffer for Workshop's Unified Console.
// Logic lives in createRigEvents.js.
import { service } from "../lib/service/index.js";
import { createRigEvents } from "./createRigEvents.js";
import { projectData } from "./projectData.js";

export const rigEvents = createRigEvents();

projectData.register("rigEvents", {
  clear: rigEvents.clear,
  load: () => {},
});

service.on("rig.event", rigEvents.onEvent);
