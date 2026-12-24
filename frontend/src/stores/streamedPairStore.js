// The app's streamed pair messages store over the service client. The logic
// lives in createStreamedPairStore.js and the API shapes in
// streamedPairApi.js; this file binds them to the app's client and routes
// the stream_message, stream_message.progress and streamed_pair.* events,
// batched (eventBatch.js).
import { service } from "../lib/service/index.js";
import { createStreamedPairStore } from "./createStreamedPairStore.js";
import { eventBatch } from "./eventBatch.js";

export { canCancel, openDirections } from "./createStreamedPairStore.js";
import { projectData } from "./projectData.js";
import { loadSignals } from "../lib/openProgress.js";
import {
  createStreamedPairApi,
  toHeldStreamItem,
  toStreamedPairEvent,
  toStreamMessage,
  toStreamProgress,
} from "./streamedPairApi.js";
import { STREAMED_PAIR_EVENTS } from "./trafficApi.js";

/** The modal's api, for its search (lib/messages/messageSearch.js). */
export const streamedPairApi = createStreamedPairApi(service);
export const streamedPairStore = createStreamedPairStore(streamedPairApi);

projectData.register("streamed-pairs", {
  signal: loadSignals.traffic,
  clear: streamedPairStore.clear,
  load: streamedPairStore.resync,
});

// A fast stream's events land in the store a batch at a time, in order,
// and are skipped completely when no streamed pair modal is open.
let openPairs = {};
let hasOpenPair = false;
streamedPairStore.subscribe((state) => {
  openPairs = state?.pairs ?? {};
  hasOpenPair = Object.keys(openPairs).length > 0;
});
const isOpenPair = (id) => hasOpenPair && (id == null || Object.prototype.hasOwnProperty.call(openPairs, String(id)));

const live = eventBatch(streamedPairStore.onEvents);
service.on("stream_message", (message) => {
  if (!isOpenPair(message?.request_id ?? message?.pair_id)) return;
  live({ message: toStreamMessage(message) });
});
service.on("stream_message.progress", (progress) => {
  if (!isOpenPair(progress?.request_id ?? progress?.pair_id)) return;
  live({ progress: toStreamProgress(progress) });
});
// An inject Checkpoint intercepts shows "Intercepted in Checkpoint" in the Inject tab.
service.on("checkpoint.held", (item) => {
  if (!hasOpenPair) return;
  streamedPairStore.onCheckpointHeld(toHeldStreamItem(item));
});
for (const name of STREAMED_PAIR_EVENTS) {
  service.on(name, (event) => {
    if (!isOpenPair(event?.request_id ?? event?.pair_id)) return;
    live({ streamedPair: toStreamedPairEvent(event) });
  });
}
