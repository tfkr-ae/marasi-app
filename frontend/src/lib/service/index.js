// The app's service client, over the browser's fetch and an EventSource
// transport that uses the desktop Go SSE fan-out hub (events_relay.go) in
// multi-window desktop builds and FetchEventSource (sse.js) on mobile and
// -tags server builds. Stores build their `api` from it (see
// docs/agents/maps/marasi-service.md, "Adding a store to the service client").
import { createServiceClient } from "./client.js";
import { createFetchEventSource } from "./sse.js";
import { createRelayEventSource, createSwitchingEventSource } from "./relayEventSource.js";
import { on } from "../runtime.js";
import {
  OpensWindows,
  SubscribeServiceEvents,
  UnsubscribeServiceEvents,
} from "../bindings/github.com/tfkr-ae/marasi-app/app.js";

const browserFetch = (...args) => globalThis.fetch(...args);
const FetchEventSource = createFetchEventSource(browserFetch);
const RelayEventSource = createRelayEventSource({
  subscribe: SubscribeServiceEvents,
  unsubscribe: UnsubscribeServiceEvents,
  onEvent: on,
});

export const service = createServiceClient({
  fetch: browserFetch,
  EventSource: createSwitchingEventSource({
    shouldRelay: () => OpensWindows(),
    RelayEventSource,
    FetchEventSource,
  }),
});
