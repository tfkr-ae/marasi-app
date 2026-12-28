// The app's service client, over the browser's fetch and the fetch-based
// EventSource (sse.js). Stores build their `api` from it (see
// docs/agents/maps/marasi-service.md, "Adding a store to the service client").
import { androidNative } from "../androidNative.js";
import { LimitWebViewNetwork } from "../bindings/github.com/tfkr-ae/marasi-app/app.js";
import { createServiceClient } from "./client.js";
import { createFetchEventSource } from "./sse.js";
import { createWebViewNetwork } from "./webViewNetwork.js";

/** What the web view may reach. An interface runs only once it is closed. */
export const webViewNetwork = createWebViewNetwork(androidNative ? androidNative.limitNetwork : LimitWebViewNetwork);

const browserFetch = async (url, init) => {
  await webViewNetwork.reach(url);
  return globalThis.fetch(url, init);
};

export const service = createServiceClient({
  fetch: browserFetch,
  EventSource: createFetchEventSource(browserFetch),
});
