// The app's Checkpoint store over the service client. The logic lives in
// createCheckpointStore.js and the API shapes in checkpointApi.js; this file
// binds them to the app's client, routes the stream's checkpoint.* events
// and joins the project load and resync.
import { writable } from "svelte/store";
import { service } from "../lib/service/index.js";
import { decodeBase64Text } from "../lib/service/bytes.js";
import { createItemContext } from "../lib/checkpoint/itemContext.js";
import { loadSignals } from "../lib/openProgress.js";
import { createCheckpointApi, toCheckpointFlags, toHeldEvent, toLeftEvent } from "./checkpointApi.js";
import { createCheckpointStore } from "./createCheckpointStore.js";
import { createCheckpointRules, createCheckpointRulesApi, NO_RULES_STATE, toRules } from "./checkpointRules.js";
import { burstSchedule, eventBatch } from "./eventBatch.js";
import { interceptFlag } from "./interceptFlag.js";
import { projectData } from "./projectData.js";
import { readPair } from "./trafficApi.js";
import { createWebSocketApi } from "./webSocketApi.js";

export {
  heldOfPair,
  isDirty,
  parseErrorOf,
  refusalOf,
  textOf,
} from "./createCheckpointStore.js";

export const checkpointStore = createCheckpointStore(createCheckpointApi(service), { interceptFlag });

// The interception rules: in the editor, as stored in the project, and
// whether Marasi runs them.
export const checkpointCode = writable("");
export const checkpointCodeApplied = writable("");
export const checkpointRulesState = writable(NO_RULES_STATE);
export const checkpointScriptDigest = writable("");
export const checkpointRules = createCheckpointRules(createCheckpointRulesApi(service), {
  code: checkpointCode,
  applied: checkpointCodeApplied,
  state: checkpointRulesState,
  digest: checkpointScriptDigest,
});

const webSocketApi = createWebSocketApi(service);

// The held items' context (a response's request, a WebSocket message's
// connection), read once per item. The layout loads it for every held item,
// so the page and the abandon toast share it.
export const checkpointItemContext = createItemContext({
  getRow: async (id, { raw = false } = {}) => {
    const pair = await readPair(service, id, { raw });
    if (!pair) return null;
    const request = pair.request ?? {};
    return { Request: { Number: pair.number, Method: request.method, Host: request.host, Path: request.path, Raw: decodeBase64Text(request.raw) } };
  },
  getConnection: (requestId) => webSocketApi.GetWebSocketConnection(requestId),
  getConnectionByID: (connectionId) => webSocketApi.GetWebSocketConnectionByID(connectionId),
});

const logged = (what) => (err) => console.error(`${what} failed:`, err);
const readRules = (resync) =>
  (resync ? checkpointRules.resync() : checkpointRules.load()).catch(logged("Reading the Checkpoint rules"));

// The held items follow the stream, a burst in one update. The rail badge
// shows the count; the layout toasts an item whose client left.
const queueEvent = eventBatch((events) => checkpointStore.onEvents(events), burstSchedule());

projectData.register("checkpoint", {
  signal: loadSignals.checkpoint,
  clear: () => {
    queueEvent.clear();
    checkpointStore.clear();
    checkpointItemContext.clear();
    interceptFlag.set(false);
  },
  hydrate: (bootstrap) => {
    queueEvent.clear();
    return checkpointStore.hydrate(bootstrap.checkpoint);
  },
  load: () => checkpointStore.populate(),
  resync: () => {
    queueEvent.clear(); // from before the reset; the read has them
    return checkpointStore.resync();
  },
});

projectData.register("checkpointRules", {
  signal: loadSignals.checkpoint,
  clear: checkpointRules.clear,
  load: () => readRules(false),
  resync: () => readRules(true),
  defer: "demand",
});

service.on("checkpoint.held", (event) => queueEvent(toHeldEvent(event)));
service.on("checkpoint.forwarded", (event) => queueEvent(toLeftEvent(event)));
service.on("checkpoint.dropped", (event) => queueEvent(toLeftEvent(event)));
service.on("proto.schema.changed", () => checkpointStore.onSchemasChanged());
service.on("checkpoint.updated", (event) => checkpointStore.onUpdated(toCheckpointFlags(event)));
service.on("checkpoint.script.updated", (event) => checkpointRules.onUpdated(toRules(event)));
