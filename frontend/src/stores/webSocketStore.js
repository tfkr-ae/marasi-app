// The app's WebSocket store over the service client. The logic lives in
// createWebSocketStore.js and the API shapes in webSocketApi.js; this file
// binds them to the app's client and routes the stream's websocket.* and
// WebSocket checkpoint.* events.
import { get, writable } from "svelte/store";
import { service } from "../lib/service/index.js";
import { toSettled } from "./checkpointApi.js";
import { createWebSocketStore } from "./createWebSocketStore.js";
import { eventBatch } from "./eventBatch.js";
import { projectData } from "./projectData.js";
import { loadSignals } from "../lib/openProgress.js";
import { createWebSocketApi, toConnection, toHeldMessage, toMessage, toProgress } from "./webSocketApi.js";

// Draft payload for the Inject tab (set via "Copy to Inject").
export const wsInjectDraft = writable(null);

/** The modal's api, for its search (lib/messages/messageSearch.js). */
export const webSocketApi = createWebSocketApi(service);
export const webSocketStore = createWebSocketStore(webSocketApi);

projectData.register("websocket", {
  signal: loadSignals.traffic,
  clear: webSocketStore.clear,
  hydrate: (bootstrap) => {
    if (typeof bootstrap?.checkpoint?.websocket_intercept === "boolean") {
      webSocketStore.setInterceptFlag(bootstrap.checkpoint.websocket_intercept);
    }
    const state = get(webSocketStore);
    const hasOpen =
      Object.keys(state.messagesByRequestId).length > 0 ||
      Object.keys(state.connectionsByRequestId).length > 0 ||
      Object.keys(state.interceptionsByRequestId).length > 0;
    if (hasOpen) return webSocketStore.resync();
  },
  load: webSocketStore.populateInterceptFlag,
  resync: webSocketStore.resync,
});

const logged = (what) => (err) => console.error(`${what} failed:`, err);

const queueLive = eventBatch((events) => webSocketStore.onLiveEvents(events));

service.on("websocket.message", (msg) => {
  if (!webSocketStore.isOpen(msg?.request_id)) return;
  queueLive({ message: toMessage(msg) });
});
service.on("websocket.progress", (progress) => {
  if (!webSocketStore.isOpen(progress?.request_id)) return;
  queueLive({ progress: toProgress(progress) });
});
service.on("websocket.opened", (event) => {
  if (!webSocketStore.isOpen(event?.request_id)) return;
  webSocketStore.upsertConnection(toConnection(event));
});
service.on("websocket.closed", (event) => {
  if (!webSocketStore.isOpen(event?.request_id)) return;
  const conn = toConnection(event);
  webSocketStore.upsertConnection(conn);
  webSocketStore.clearInterceptions(conn.RequestID);
});

// A dropped connection ends the modal's read of its messages; it goes on here
// when the stream reopens or the browser regains connectivity.
service.on("stream.open", () => webSocketStore.resumeReads());
if (typeof window !== "undefined") {
  window.addEventListener("online", () => webSocketStore.resumeReads());
}

// The modal's Checkpoint tab: a held message joins its connection's queue,
// and leaves it wherever it was forwarded or dropped.
service.on("checkpoint.held", (item) => {
  if (item?.type === "websocket") webSocketStore.upsertInterception(toHeldMessage(item));
});
const onLeft = (event) => webSocketStore.onSettled(toSettled(event)).catch(logged("Reading WebSocket Checkpoint"));
service.on("checkpoint.forwarded", onLeft);
service.on("checkpoint.dropped", onLeft);
service.on("checkpoint.updated", ({ websocket_intercept }) => {
  if (typeof websocket_intercept === "boolean") webSocketStore.setInterceptFlag(websocket_intercept);
});
