// The app's service client, over the browser's fetch and the fetch-based
// EventSource (sse.js). Stores build their `api` from it (see
// docs/agents/maps/marasi-service.md, "Adding a store to the service client").
import { androidNative } from "../androidNative.js";
import { InterfacesBlocked, LimitWebViewNetwork } from "../bindings/github.com/tfkr-ae/marasi-app/app.js";
import { platformCheck } from "../platform.js";
import { createServiceClient } from "./client.js";
import { createFetchEventSource } from "./sse.js";
import { createWebViewNetwork } from "./webViewNetwork.js";

const PAGE_KEY = "marasi-network-page";
const LIMITS = { ios: LimitWebViewNetwork, android: androidNative?.limitNetwork };

/** What the web view may reach. An interface runs only while it is closed. */
export const webViewNetwork = createWebViewNetwork({
  limit: platformCheck.then((name) => LIMITS[name] ?? null),
  blocked: InterfacesBlocked,
  // The proxy fails this at once. Its answer comes over the way the frames'
  // own requests went, and so after them. No such name can exist.
  settle: () => globalThis.fetch("https://frames.invalid/", { mode: "no-cors", signal: AbortSignal.timeout(1000) }).catch(() => {}),
  // Not the time, which can be set back.
  page: () => {
    const page = Number(localStorage.getItem(PAGE_KEY) ?? 0) + 1;
    localStorage.setItem(PAGE_KEY, String(page));
    return page;
  },
});

const browserFetch = async (url, init) => {
  await webViewNetwork.reach(url);
  return globalThis.fetch(url, init);
};

export const service = createServiceClient({
  fetch: browserFetch,
  EventSource: createFetchEventSource(browserFetch),
});
